#include "ratex_ohos.h"

#include <napi/native_api.h>
#include <native_drawing/drawing_bitmap.h>
#include <native_drawing/drawing_brush.h>
#include <native_drawing/drawing_canvas.h>
#include <native_drawing/drawing_color.h>
#include <native_drawing/drawing_font.h>
#include <native_drawing/drawing_font_mgr.h>
#include <native_drawing/drawing_memory_stream.h>
#include <native_drawing/drawing_path.h>
#include <native_drawing/drawing_path_effect.h>
#include <native_drawing/drawing_pen.h>
#include <native_drawing/drawing_rect.h>
#include <native_drawing/drawing_text_blob.h>
#include <native_drawing/drawing_text_typography.h>
#include <native_drawing/drawing_typeface.h>
#include <native_drawing/drawing_types.h>

#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstring>
#include <mutex>
#include <string>
#include <unordered_map>
#include <vector>

namespace {

constexpr int32_t DEFAULT_MAX_PIXEL_WIDTH = 8192;
constexpr int32_t DEFAULT_MAX_PIXEL_HEIGHT = 4096;
constexpr double MAX_TOTAL_PIXELS = 8000000.0; // ~32 MB RGBA8888 ceiling
constexpr size_t MAX_FONT_BYTES = 4 * 1024 * 1024;
constexpr size_t MAX_FALLBACK_CACHE = 4096;

size_t EncodeUtf8(uint32_t cp, char out[8]) {
    if (cp > 0x10FFFF || (cp >= 0xD800 && cp <= 0xDFFF)) {
        out[0] = '\0';
        return 0;
    }
    if (cp <= 0x7F) {
        out[0] = static_cast<char>(cp);
        out[1] = '\0';
        return 1;
    }
    if (cp <= 0x7FF) {
        out[0] = static_cast<char>(0xC0 | (cp >> 6));
        out[1] = static_cast<char>(0x80 | (cp & 0x3F));
        out[2] = '\0';
        return 2;
    }
    if (cp <= 0xFFFF) {
        out[0] = static_cast<char>(0xE0 | (cp >> 12));
        out[1] = static_cast<char>(0x80 | ((cp >> 6) & 0x3F));
        out[2] = static_cast<char>(0x80 | (cp & 0x3F));
        out[3] = '\0';
        return 3;
    }
    out[0] = static_cast<char>(0xF0 | (cp >> 18));
    out[1] = static_cast<char>(0x80 | ((cp >> 12) & 0x3F));
    out[2] = static_cast<char>(0x80 | ((cp >> 6) & 0x3F));
    out[3] = static_cast<char>(0x80 | (cp & 0x3F));
    out[4] = '\0';
    return 4;
}

uint32_t PackColor(float r, float g, float b, float a) {
    auto toByte = [](float v) -> uint32_t {
        if (!std::isfinite(v)) return 0;
        const float clamped = std::clamp(v, 0.0f, 1.0f);
        return static_cast<uint32_t>(std::lround(clamped * 255.0f));
    };
    return OH_Drawing_ColorSetArgb(toByte(a), toByte(r), toByte(g), toByte(b));
}

bool IsFallbackFontName(const char *name, size_t len) {
    if (!name || len == 0) return true;
    const std::string_view sv(name, len);
    return sv == "CJK-Regular" || sv == "CJK-Fallback" || sv == "Emoji-Fallback";
}

class FontRegistry {
public:
    static FontRegistry &Instance() {
        static FontRegistry instance;
        return instance;
    }

    bool RegisterKatexFont(const std::string &fontId, const void *bytes, size_t length) {
        if (fontId.empty() || !bytes || length == 0 || length > MAX_FONT_BYTES) {
            return false;
        }
        std::lock_guard<std::mutex> lock(mutex_);
        if (katex_.find(fontId) != katex_.end()) {
            return true;
        }
        OH_Drawing_MemoryStream *stream = OH_Drawing_MemoryStreamCreate(bytes, length, true);
        if (!stream) {
            return false;
        }
        // Ownership of stream transfers to OH_Drawing_TypefaceCreateFromStream.
        OH_Drawing_Typeface *typeface = OH_Drawing_TypefaceCreateFromStream(stream, 0);
        if (!typeface) {
            return false;
        }
        katex_[fontId] = typeface;
        return true;
    }

    OH_Drawing_Typeface *FindKatexFont(const std::string &fontId) {
        std::lock_guard<std::mutex> lock(mutex_);
        auto it = katex_.find(fontId);
        return it == katex_.end() ? nullptr : it->second;
    }

    OH_Drawing_Typeface *DefaultTypeface() {
        std::lock_guard<std::mutex> lock(mutex_);
        EnsureSystemLocked();
        return defaultTypeface_;
    }

    OH_Drawing_Typeface *ResolveFallback(uint32_t codePoint, bool &needsDestroy) {
        needsDestroy = false;
        std::lock_guard<std::mutex> lock(mutex_);
        EnsureSystemLocked();
        auto cached = fallbackByCode_.find(codePoint);
        if (cached != fallbackByCode_.end()) {
            return cached->second ? cached->second : defaultTypeface_;
        }
        OH_Drawing_Typeface *matched = nullptr;
        if (fontMgr_) {
            static const char *kBcp47[] = {"zh-Hans", "en"};
            OH_Drawing_FontStyleStruct style{};
            style.weight = FONT_WEIGHT_400;
            style.width = FONT_WIDTH_NORMAL;
            style.slant = FONT_STYLE_NORMAL;
            matched = OH_Drawing_FontMgrMatchFamilyStyleCharacter(
                fontMgr_, nullptr, style, kBcp47, 2, static_cast<int32_t>(codePoint));
        }
        if (matched) {
            if (fallbackByCode_.size() < MAX_FALLBACK_CACHE) {
                fallbackByCode_[codePoint] = matched;
                return matched;
            }
            needsDestroy = true;
            return matched;
        }
        if (fallbackByCode_.size() < MAX_FALLBACK_CACHE) {
            fallbackByCode_[codePoint] = nullptr;
        }
        return defaultTypeface_;
    }

private:
    FontRegistry() = default;
    ~FontRegistry() {
        for (auto &entry : katex_) {
            if (entry.second) OH_Drawing_TypefaceDestroy(entry.second);
        }
        for (auto &entry : fallbackByCode_) {
            if (entry.second) OH_Drawing_TypefaceDestroy(entry.second);
        }
        if (defaultTypeface_) OH_Drawing_TypefaceDestroy(defaultTypeface_);
        if (fontMgr_) OH_Drawing_FontMgrDestroy(fontMgr_);
    }

    void EnsureSystemLocked() {
        if (!defaultTypeface_) {
            defaultTypeface_ = OH_Drawing_TypefaceCreateDefault();
        }
        if (!fontMgr_) {
            fontMgr_ = OH_Drawing_FontMgrCreate();
        }
    }

    std::mutex mutex_;
    std::unordered_map<std::string, OH_Drawing_Typeface *> katex_;
    std::unordered_map<uint32_t, OH_Drawing_Typeface *> fallbackByCode_;
    OH_Drawing_FontMgr *fontMgr_ = nullptr;
    OH_Drawing_Typeface *defaultTypeface_ = nullptr;
};

struct RenderContext {
    double fontSizeVp = 16.0;
    double density = 3.0;
    int32_t maxPixelWidth = DEFAULT_MAX_PIXEL_WIDTH;
    int32_t maxPixelHeight = DEFAULT_MAX_PIXEL_HEIGHT;

    double drawFontPx = 48.0;
    double drawPadLeft = 0.0;
    double drawPadTop = 0.0;

    double widthVp = 0.0;
    double heightVp = 0.0;
    double depthVp = 0.0;
    double totalHeightVp = 0.0;

    int32_t pixelWidth = 0;
    int32_t pixelHeight = 0;
    bool empty = false;
    bool failed = false;
    std::string error;

    OH_Drawing_Bitmap *bitmap = nullptr;
    OH_Drawing_Canvas *canvas = nullptr;
    OH_Drawing_Brush *brush = nullptr;
    OH_Drawing_Pen *pen = nullptr;
    OH_Drawing_Font *font = nullptr;
    OH_Drawing_Font *measureFont = nullptr;

    OH_Drawing_Path *currentPath = nullptr;
    double pathOriginX = 0.0;
    double pathOriginY = 0.0;
    bool pathFill = true;
    uint32_t pathColor = 0xFF000000;

    RenderContext() {
        brush = OH_Drawing_BrushCreate();
        pen = OH_Drawing_PenCreate();
        font = OH_Drawing_FontCreate();
        measureFont = OH_Drawing_FontCreate();
        if (brush) OH_Drawing_BrushSetAntiAlias(brush, true);
        if (pen) OH_Drawing_PenSetAntiAlias(pen, true);
        if (font) {
            OH_Drawing_FontSetEdging(font, FONT_EDGING_ANTI_ALIAS);
            OH_Drawing_FontSetSubpixel(font, true);
        }
    }

    ~RenderContext() {
        if (currentPath) OH_Drawing_PathDestroy(currentPath);
        if (canvas) OH_Drawing_CanvasDestroy(canvas);
        if (bitmap) OH_Drawing_BitmapDestroy(bitmap);
        if (font) OH_Drawing_FontDestroy(font);
        if (measureFont) OH_Drawing_FontDestroy(measureFont);
        if (brush) OH_Drawing_BrushDestroy(brush);
        if (pen) OH_Drawing_PenDestroy(pen);
    }

    static int MeasureGlyph(void *userData, uint32_t charCode, RatexOhosFallbackMetric *out) {
        auto *ctx = static_cast<RenderContext *>(userData);
        if (!ctx || !ctx->measureFont || !out) return 0;
        char utf8[8];
        const size_t utf8Len = EncodeUtf8(charCode, utf8);
        if (utf8Len == 0) return 0;

        bool destroyTf = false;
        OH_Drawing_Typeface *tf = FontRegistry::Instance().ResolveFallback(charCode, destroyTf);
        if (!tf) return 0;

        constexpr float kRefSize = 100.0f;
        OH_Drawing_FontSetTypeface(ctx->measureFont, tf);
        OH_Drawing_FontSetTextSize(ctx->measureFont, kRefSize);

        float widthPx = 0.0f;
        OH_Drawing_ErrorCode rc = OH_Drawing_FontMeasureSingleCharacter(ctx->measureFont, utf8, &widthPx);
        if (rc != OH_DRAWING_SUCCESS || !std::isfinite(widthPx) || widthPx <= 0.0f) {
            rc = OH_Drawing_FontMeasureText(
                ctx->measureFont, utf8, utf8Len, TEXT_ENCODING_UTF8, nullptr, &widthPx);
        }
        OH_Drawing_Font_Metrics metrics{};
        OH_Drawing_FontGetMetrics(ctx->measureFont, &metrics);

        if (destroyTf) {
            OH_Drawing_TypefaceDestroy(tf);
        }

        if (rc != OH_DRAWING_SUCCESS || !std::isfinite(widthPx) || widthPx <= 0.0f) {
            return 0;
        }
        const double widthEm = std::clamp(static_cast<double>(widthPx) / kRefSize, 0.1, 4.0);
        const double ascentEm = std::isfinite(metrics.ascent) ? std::abs(static_cast<double>(metrics.ascent)) / kRefSize : 0.8;
        const double descentEm = std::isfinite(metrics.descent) ? std::max(0.0, static_cast<double>(metrics.descent)) / kRefSize : 0.2;
        out->width = widthEm;
        out->height = std::clamp(ascentEm, 0.1, 2.5);
        out->depth = std::clamp(descentEm, 0.0, 1.5);
        return 1;
    }

    static void OnBegin(void *userData, double widthEm, double heightEm, double depthEm, size_t itemCount) {
        auto *ctx = static_cast<RenderContext *>(userData);
        if (!ctx) return;

        const double totalEm = heightEm + depthEm;
        if (itemCount == 0 || widthEm <= 0.0 || totalEm <= 0.0) {
            ctx->empty = true;
            ctx->widthVp = 0.0;
            ctx->heightVp = 0.0;
            ctx->depthVp = 0.0;
            ctx->totalHeightVp = 0.0;
            return;
        }

        const double baseFontPx = ctx->fontSizeVp * ctx->density;
        const double padLeftPx = std::ceil(std::max(2.0, 0.06 * baseFontPx));
        const double padRightPx = std::ceil(std::max(3.0, 0.12 * baseFontPx));
        const double padTopPx = std::ceil(std::max(2.0, 0.08 * baseFontPx));
        const double padBottomPx = std::ceil(std::max(2.0, 0.08 * baseFontPx));

        const double rawWidthPx = std::ceil(widthEm * baseFontPx + padLeftPx + padRightPx);
        const double rawHeightPx = std::ceil(totalEm * baseFontPx + padTopPx + padBottomPx);

        double scaleDown = 1.0;
        if (rawWidthPx > ctx->maxPixelWidth) {
            scaleDown = std::min(scaleDown, static_cast<double>(ctx->maxPixelWidth) / rawWidthPx);
        }
        if (rawHeightPx > ctx->maxPixelHeight) {
            scaleDown = std::min(scaleDown, static_cast<double>(ctx->maxPixelHeight) / rawHeightPx);
        }
        const double scaledPixels = (rawWidthPx * scaleDown) * (rawHeightPx * scaleDown);
        if (scaledPixels > MAX_TOTAL_PIXELS) {
            scaleDown *= std::sqrt(MAX_TOTAL_PIXELS / scaledPixels);
        }

        const int32_t pixelW = std::max<int32_t>(1, static_cast<int32_t>(std::ceil(rawWidthPx * scaleDown)));
        const int32_t pixelH = std::max<int32_t>(1, static_cast<int32_t>(std::ceil(rawHeightPx * scaleDown)));

        ctx->pixelWidth = pixelW;
        ctx->pixelHeight = pixelH;
        ctx->drawFontPx = baseFontPx * scaleDown;
        ctx->drawPadLeft = padLeftPx * scaleDown;
        ctx->drawPadTop = padTopPx * scaleDown;

        ctx->widthVp = rawWidthPx / ctx->density;
        ctx->heightVp = (padTopPx + heightEm * baseFontPx) / ctx->density;
        ctx->depthVp = (depthEm * baseFontPx + padBottomPx) / ctx->density;
        ctx->totalHeightVp = ctx->heightVp + ctx->depthVp;

        ctx->bitmap = OH_Drawing_BitmapCreate();
        ctx->canvas = OH_Drawing_CanvasCreate();
        if (!ctx->bitmap || !ctx->canvas) {
            ctx->failed = true;
            ctx->error = "Failed to create drawing canvas";
            return;
        }
        OH_Drawing_BitmapFormat fmt{COLOR_FORMAT_RGBA_8888, ALPHA_FORMAT_PREMUL};
        OH_Drawing_BitmapBuild(ctx->bitmap, static_cast<uint32_t>(pixelW), static_cast<uint32_t>(pixelH), &fmt);
        OH_Drawing_CanvasBind(ctx->canvas, ctx->bitmap);
        OH_Drawing_CanvasClear(ctx->canvas, 0x00000000);
    }

    static void OnGlyph(
        void *userData,
        double x,
        double y,
        double scale,
        const char *fontName,
        size_t fontLen,
        uint32_t charCode,
        float r,
        float g,
        float b,
        float a
    ) {
        auto *ctx = static_cast<RenderContext *>(userData);
        if (!ctx || ctx->empty || ctx->failed || !ctx->canvas || !ctx->font || !ctx->brush) return;

        char utf8[8];
        const size_t utf8Len = EncodeUtf8(charCode, utf8);
        if (utf8Len == 0) return;

        const float textSize = static_cast<float>(ctx->drawFontPx * scale);
        if (!std::isfinite(textSize) || textSize <= 0.1f) return;

        const float xPx = static_cast<float>(ctx->drawPadLeft + x * ctx->drawFontPx);
        const float yPx = static_cast<float>(ctx->drawPadTop + y * ctx->drawFontPx);

        OH_Drawing_BrushSetColor(ctx->brush, PackColor(r, g, b, a));
        OH_Drawing_CanvasDetachPen(ctx->canvas);
        OH_Drawing_CanvasAttachBrush(ctx->canvas, ctx->brush);

        OH_Drawing_Typeface *tf = nullptr;
        bool useFallback = IsFallbackFontName(fontName, fontLen);
        bool destroyTf = false;
        if (!useFallback) {
            tf = FontRegistry::Instance().FindKatexFont(std::string(fontName, fontLen));
            if (tf) {
                OH_Drawing_FontSetTypeface(ctx->font, tf);
                OH_Drawing_FontSetTextSize(ctx->font, textSize);
                uint16_t glyphId = 0;
                const uint32_t count = OH_Drawing_FontTextToGlyphs(
                    ctx->font, utf8, static_cast<uint32_t>(utf8Len), TEXT_ENCODING_UTF8, &glyphId, 1);
                if (count == 0 || glyphId == 0) {
                    useFallback = true;
                }
            } else {
                useFallback = true;
            }
        }

        if (!useFallback && tf) {
            OH_Drawing_TextBlob *blob =
                OH_Drawing_TextBlobCreateFromText(utf8, utf8Len, ctx->font, TEXT_ENCODING_UTF8);
            if (blob) {
                OH_Drawing_CanvasDrawTextBlob(ctx->canvas, blob, xPx, yPx);
                OH_Drawing_TextBlobDestroy(blob);
                return;
            }
        }

        OH_Drawing_Typeface *fallbackTf = FontRegistry::Instance().ResolveFallback(charCode, destroyTf);
        if (fallbackTf) {
            OH_Drawing_FontSetTypeface(ctx->font, fallbackTf);
            OH_Drawing_FontSetTextSize(ctx->font, textSize);
            OH_Drawing_CanvasDrawSingleCharacter(ctx->canvas, utf8, ctx->font, xPx, yPx);
            if (destroyTf) {
                OH_Drawing_TypefaceDestroy(fallbackTf);
            }
        }
    }

    static void OnLine(
        void *userData,
        double x,
        double y,
        double width,
        double thickness,
        int dashed,
        float r,
        float g,
        float b,
        float a
    ) {
        auto *ctx = static_cast<RenderContext *>(userData);
        if (!ctx || ctx->empty || ctx->failed || !ctx->canvas || !ctx->brush || !ctx->pen) return;

        const float minThickness = std::max(1.0f, static_cast<float>(0.5 * ctx->density));
        const float t = std::max(minThickness, static_cast<float>(thickness * ctx->drawFontPx));
        const float left = static_cast<float>(ctx->drawPadLeft + x * ctx->drawFontPx);
        const float right = static_cast<float>(ctx->drawPadLeft + (x + width) * ctx->drawFontPx);
        const float centerY = static_cast<float>(ctx->drawPadTop + y * ctx->drawFontPx);
        const uint32_t color = PackColor(r, g, b, a);

        if (dashed) {
            float intervals[2] = {t * 3.0f, t * 3.0f};
            OH_Drawing_PathEffect *dashEffect = OH_Drawing_CreateDashPathEffect(intervals, 2, 0.0f);
            OH_Drawing_PenSetColor(ctx->pen, color);
            OH_Drawing_PenSetWidth(ctx->pen, t);
            OH_Drawing_PenSetCap(ctx->pen, LINE_FLAT_CAP);
            OH_Drawing_PenSetPathEffect(ctx->pen, dashEffect);
            OH_Drawing_CanvasDetachBrush(ctx->canvas);
            OH_Drawing_CanvasAttachPen(ctx->canvas, ctx->pen);
            OH_Drawing_CanvasDrawLine(ctx->canvas, left, centerY, right, centerY);
            OH_Drawing_PenSetPathEffect(ctx->pen, nullptr);
            if (dashEffect) OH_Drawing_PathEffectDestroy(dashEffect);
        } else {
            OH_Drawing_Rect *rect = OH_Drawing_RectCreate(left, centerY - t * 0.5f, right, centerY + t * 0.5f);
            if (!rect) return;
            OH_Drawing_BrushSetColor(ctx->brush, color);
            OH_Drawing_CanvasDetachPen(ctx->canvas);
            OH_Drawing_CanvasAttachBrush(ctx->canvas, ctx->brush);
            OH_Drawing_CanvasDrawRect(ctx->canvas, rect);
            OH_Drawing_RectDestroy(rect);
        }
    }

    static void OnRect(
        void *userData,
        double x,
        double y,
        double width,
        double height,
        float r,
        float g,
        float b,
        float a
    ) {
        auto *ctx = static_cast<RenderContext *>(userData);
        if (!ctx || ctx->empty || ctx->failed || !ctx->canvas || !ctx->brush) return;

        const float left = static_cast<float>(ctx->drawPadLeft + x * ctx->drawFontPx);
        const float top = static_cast<float>(ctx->drawPadTop + y * ctx->drawFontPx);
        const float right = static_cast<float>(ctx->drawPadLeft + (x + width) * ctx->drawFontPx);
        const float bottom = static_cast<float>(ctx->drawPadTop + (y + height) * ctx->drawFontPx);
        OH_Drawing_Rect *rect = OH_Drawing_RectCreate(left, top, right, bottom);
        if (!rect) return;
        OH_Drawing_BrushSetColor(ctx->brush, PackColor(r, g, b, a));
        OH_Drawing_CanvasDetachPen(ctx->canvas);
        OH_Drawing_CanvasAttachBrush(ctx->canvas, ctx->brush);
        OH_Drawing_CanvasDrawRect(ctx->canvas, rect);
        OH_Drawing_RectDestroy(rect);
    }

    static void OnPathBegin(
        void *userData,
        double x,
        double y,
        int fill,
        float r,
        float g,
        float b,
        float a
    ) {
        auto *ctx = static_cast<RenderContext *>(userData);
        if (!ctx || ctx->empty || ctx->failed) return;
        if (ctx->currentPath) {
            OH_Drawing_PathDestroy(ctx->currentPath);
            ctx->currentPath = nullptr;
        }
        ctx->currentPath = OH_Drawing_PathCreate();
        ctx->pathOriginX = ctx->drawPadLeft + x * ctx->drawFontPx;
        ctx->pathOriginY = ctx->drawPadTop + y * ctx->drawFontPx;
        ctx->pathFill = (fill != 0);
        ctx->pathColor = PackColor(r, g, b, a);
    }

    static void OnPathMoveTo(void *userData, double x, double y) {
        auto *ctx = static_cast<RenderContext *>(userData);
        if (!ctx || !ctx->currentPath) return;
        OH_Drawing_PathMoveTo(
            ctx->currentPath,
            static_cast<float>(ctx->pathOriginX + x * ctx->drawFontPx),
            static_cast<float>(ctx->pathOriginY + y * ctx->drawFontPx));
    }

    static void OnPathLineTo(void *userData, double x, double y) {
        auto *ctx = static_cast<RenderContext *>(userData);
        if (!ctx || !ctx->currentPath) return;
        OH_Drawing_PathLineTo(
            ctx->currentPath,
            static_cast<float>(ctx->pathOriginX + x * ctx->drawFontPx),
            static_cast<float>(ctx->pathOriginY + y * ctx->drawFontPx));
    }

    static void OnPathQuadTo(void *userData, double x1, double y1, double x, double y) {
        auto *ctx = static_cast<RenderContext *>(userData);
        if (!ctx || !ctx->currentPath) return;
        OH_Drawing_PathQuadTo(
            ctx->currentPath,
            static_cast<float>(ctx->pathOriginX + x1 * ctx->drawFontPx),
            static_cast<float>(ctx->pathOriginY + y1 * ctx->drawFontPx),
            static_cast<float>(ctx->pathOriginX + x * ctx->drawFontPx),
            static_cast<float>(ctx->pathOriginY + y * ctx->drawFontPx));
    }

    static void OnPathCubicTo(
        void *userData,
        double x1,
        double y1,
        double x2,
        double y2,
        double x,
        double y
    ) {
        auto *ctx = static_cast<RenderContext *>(userData);
        if (!ctx || !ctx->currentPath) return;
        OH_Drawing_PathCubicTo(
            ctx->currentPath,
            static_cast<float>(ctx->pathOriginX + x1 * ctx->drawFontPx),
            static_cast<float>(ctx->pathOriginY + y1 * ctx->drawFontPx),
            static_cast<float>(ctx->pathOriginX + x2 * ctx->drawFontPx),
            static_cast<float>(ctx->pathOriginY + y2 * ctx->drawFontPx),
            static_cast<float>(ctx->pathOriginX + x * ctx->drawFontPx),
            static_cast<float>(ctx->pathOriginY + y * ctx->drawFontPx));
    }

    static void OnPathClose(void *userData) {
        auto *ctx = static_cast<RenderContext *>(userData);
        if (!ctx || !ctx->currentPath) return;
        OH_Drawing_PathClose(ctx->currentPath);
    }

    static void OnPathEnd(void *userData) {
        auto *ctx = static_cast<RenderContext *>(userData);
        if (!ctx || !ctx->currentPath) return;
        if (!ctx->empty && !ctx->failed && ctx->canvas) {
            if (ctx->pathFill && ctx->brush) {
                OH_Drawing_BrushSetColor(ctx->brush, ctx->pathColor);
                OH_Drawing_CanvasDetachPen(ctx->canvas);
                OH_Drawing_CanvasAttachBrush(ctx->canvas, ctx->brush);
                OH_Drawing_CanvasDrawPath(ctx->canvas, ctx->currentPath);
            } else if (ctx->pen) {
                const float strokeW = std::max(1.0f, static_cast<float>(0.04 * ctx->drawFontPx));
                OH_Drawing_PenSetColor(ctx->pen, ctx->pathColor);
                OH_Drawing_PenSetWidth(ctx->pen, strokeW);
                OH_Drawing_PenSetPathEffect(ctx->pen, nullptr);
                OH_Drawing_CanvasDetachBrush(ctx->canvas);
                OH_Drawing_CanvasAttachPen(ctx->canvas, ctx->pen);
                OH_Drawing_CanvasDrawPath(ctx->canvas, ctx->currentPath);
            }
        }
        OH_Drawing_PathDestroy(ctx->currentPath);
        ctx->currentPath = nullptr;
    }
};

napi_value MakeNumber(napi_env env, double value) {
    napi_value result = nullptr;
    napi_create_double(env, value, &result);
    return result;
}

napi_value MakeBool(napi_env env, bool value) {
    napi_value result = nullptr;
    napi_get_boolean(env, value, &result);
    return result;
}

napi_value MakeString(napi_env env, const std::string &value) {
    napi_value result = nullptr;
    napi_create_string_utf8(env, value.c_str(), value.size(), &result);
    return result;
}

bool ReadUtf8String(napi_env env, napi_value value, std::string &out) {
    size_t len = 0;
    if (napi_get_value_string_utf8(env, value, nullptr, 0, &len) != napi_ok) {
        return false;
    }
    out.resize(len);
    if (len == 0) return true;
    size_t copied = 0;
    if (napi_get_value_string_utf8(env, value, out.data(), len + 1, &copied) != napi_ok) {
        return false;
    }
    out.resize(copied);
    return true;
}

napi_value MakeErrorResult(napi_env env, const std::string &message) {
    napi_value obj = nullptr;
    napi_create_object(env, &obj);
    napi_set_named_property(env, obj, "ok", MakeBool(env, false));
    napi_set_named_property(env, obj, "error", MakeString(env, message));
    napi_set_named_property(env, obj, "widthVp", MakeNumber(env, 0));
    napi_set_named_property(env, obj, "heightVp", MakeNumber(env, 0));
    napi_set_named_property(env, obj, "depthVp", MakeNumber(env, 0));
    napi_set_named_property(env, obj, "totalHeightVp", MakeNumber(env, 0));
    napi_set_named_property(env, obj, "pixelWidth", MakeNumber(env, 0));
    napi_set_named_property(env, obj, "pixelHeight", MakeNumber(env, 0));
    return obj;
}

napi_value RegisterFont(napi_env env, napi_callback_info info) {
    size_t argc = 2;
    napi_value args[2];
    napi_get_cb_info(env, info, &argc, args, nullptr, nullptr);
    if (argc < 2) {
        return MakeBool(env, false);
    }
    std::string fontId;
    if (!ReadUtf8String(env, args[0], fontId) || fontId.empty()) {
        return MakeBool(env, false);
    }
    void *data = nullptr;
    size_t byteLen = 0;
    bool isTypedArray = false;
    if (napi_is_typedarray(env, args[1], &isTypedArray) == napi_ok && isTypedArray) {
        napi_typedarray_type type{};
        size_t length = 0;
        napi_value arrayBuffer = nullptr;
        size_t offset = 0;
        if (napi_get_typedarray_info(env, args[1], &type, &length, &data, &arrayBuffer, &offset) != napi_ok) {
            return MakeBool(env, false);
        }
        byteLen = length;
    } else if (napi_get_arraybuffer_info(env, args[1], &data, &byteLen) != napi_ok) {
        return MakeBool(env, false);
    }
    const bool ok = FontRegistry::Instance().RegisterKatexFont(fontId, data, byteLen);
    return MakeBool(env, ok);
}

napi_value Render(napi_env env, napi_callback_info info) {
    size_t argc = 7;
    napi_value args[7];
    napi_get_cb_info(env, info, &argc, args, nullptr, nullptr);
    if (argc < 5) {
        return MakeErrorResult(env, "Invalid render arguments");
    }

    std::string latex;
    bool displayMode = true;
    double fontSizeVp = 16.0;
    double density = 3.0;
    double colorDouble = 0xFF181818;
    if (!ReadUtf8String(env, args[0], latex) ||
        napi_get_value_bool(env, args[1], &displayMode) != napi_ok ||
        napi_get_value_double(env, args[2], &fontSizeVp) != napi_ok ||
        napi_get_value_double(env, args[3], &density) != napi_ok ||
        napi_get_value_double(env, args[4], &colorDouble) != napi_ok) {
        return MakeErrorResult(env, "Invalid render parameter types");
    }

    if (!std::isfinite(fontSizeVp) || fontSizeVp < 4.0 || fontSizeVp > 256.0) {
        fontSizeVp = 16.0;
    }
    if (!std::isfinite(density) || density < 0.5 || density > 8.0) {
        density = 3.0;
    }

    int32_t maxW = DEFAULT_MAX_PIXEL_WIDTH;
    int32_t maxH = DEFAULT_MAX_PIXEL_HEIGHT;
    if (argc >= 6) {
        int32_t value = 0;
        if (napi_get_value_int32(env, args[5], &value) == napi_ok && value >= 64 && value <= 16384) {
            maxW = value;
        }
    }
    if (argc >= 7) {
        int32_t value = 0;
        if (napi_get_value_int32(env, args[6], &value) == napi_ok && value >= 64 && value <= 8192) {
            maxH = value;
        }
    }

    const uint32_t argb = static_cast<uint32_t>(
        std::isfinite(colorDouble) ? (static_cast<int64_t>(colorDouble) & 0xFFFFFFFFLL) : 0xFF181818LL);
    const float a = static_cast<float>((argb >> 24) & 0xFF) / 255.0f;
    const float r = static_cast<float>((argb >> 16) & 0xFF) / 255.0f;
    const float g = static_cast<float>((argb >> 8) & 0xFF) / 255.0f;
    const float b = static_cast<float>(argb & 0xFF) / 255.0f;

    RenderContext ctx;
    ctx.fontSizeVp = fontSizeVp;
    ctx.density = density;
    ctx.maxPixelWidth = maxW;
    ctx.maxPixelHeight = maxH;

    RatexOhosDrawCallbacks callbacks{};
    callbacks.user_data = &ctx;
    callbacks.on_begin = RenderContext::OnBegin;
    callbacks.on_glyph = RenderContext::OnGlyph;
    callbacks.on_line = RenderContext::OnLine;
    callbacks.on_rect = RenderContext::OnRect;
    callbacks.on_path_begin = RenderContext::OnPathBegin;
    callbacks.on_path_move_to = RenderContext::OnPathMoveTo;
    callbacks.on_path_line_to = RenderContext::OnPathLineTo;
    callbacks.on_path_quad_to = RenderContext::OnPathQuadTo;
    callbacks.on_path_cubic_to = RenderContext::OnPathCubicTo;
    callbacks.on_path_close = RenderContext::OnPathClose;
    callbacks.on_path_end = RenderContext::OnPathEnd;

    char errBuf[512]{};
    const int rc = ratex_ohos_render(
        latex.data(),
        latex.size(),
        displayMode ? 1 : 0,
        r,
        g,
        b,
        a,
        RenderContext::MeasureGlyph,
        &ctx,
        &callbacks,
        errBuf,
        sizeof(errBuf));

    if (rc != 0) {
        return MakeErrorResult(env, errBuf[0] ? std::string(errBuf) : "RaTeX layout failed");
    }
    if (ctx.failed) {
        return MakeErrorResult(env, ctx.error.empty() ? "Drawing failed" : ctx.error);
    }

    napi_value obj = nullptr;
    napi_create_object(env, &obj);
    napi_set_named_property(env, obj, "ok", MakeBool(env, true));
    napi_set_named_property(env, obj, "error", MakeString(env, ""));
    napi_set_named_property(env, obj, "widthVp", MakeNumber(env, ctx.widthVp));
    napi_set_named_property(env, obj, "heightVp", MakeNumber(env, ctx.heightVp));
    napi_set_named_property(env, obj, "depthVp", MakeNumber(env, ctx.depthVp));
    napi_set_named_property(env, obj, "totalHeightVp", MakeNumber(env, ctx.totalHeightVp));
    napi_set_named_property(env, obj, "pixelWidth", MakeNumber(env, ctx.pixelWidth));
    napi_set_named_property(env, obj, "pixelHeight", MakeNumber(env, ctx.pixelHeight));

    if (!ctx.empty && ctx.bitmap && ctx.pixelWidth > 0 && ctx.pixelHeight > 0) {
        const size_t rowBytes = static_cast<size_t>(ctx.pixelWidth) * 4;
        const size_t byteLen = rowBytes * static_cast<size_t>(ctx.pixelHeight);
        void *outPixels = nullptr;
        napi_value arrayBuffer = nullptr;
        if (napi_create_arraybuffer(env, byteLen, &outPixels, &arrayBuffer) != napi_ok || !outPixels) {
            return MakeErrorResult(env, "Failed to allocate pixel buffer");
        }
        OH_Drawing_Image_Info dstInfo{
            ctx.pixelWidth,
            ctx.pixelHeight,
            COLOR_FORMAT_RGBA_8888,
            ALPHA_FORMAT_PREMUL
        };
        if (!OH_Drawing_BitmapReadPixels(ctx.bitmap, &dstInfo, outPixels, rowBytes, 0, 0)) {
            void *srcPixels = OH_Drawing_BitmapGetPixels(ctx.bitmap);
            if (!srcPixels) {
                return MakeErrorResult(env, "Failed to read rendered pixels");
            }
            std::memcpy(outPixels, srcPixels, byteLen);
        }
        napi_set_named_property(env, obj, "pixels", arrayBuffer);
    }
    return obj;
}

napi_value Init(napi_env env, napi_value exports) {
    const napi_property_descriptor properties[] = {
        {"registerFont", nullptr, RegisterFont, nullptr, nullptr, nullptr, napi_default, nullptr},
        {"render", nullptr, Render, nullptr, nullptr, nullptr, napi_default, nullptr},
    };
    napi_define_properties(env, exports, sizeof(properties) / sizeof(properties[0]), properties);
    return exports;
}

napi_module module = {1, 0, nullptr, Init, "t3math", nullptr, {0}};
__attribute__((constructor)) void Register() { napi_module_register(&module); }

} // namespace

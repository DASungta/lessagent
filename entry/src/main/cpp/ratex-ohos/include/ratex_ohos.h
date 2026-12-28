#ifndef RATEX_OHOS_H
#define RATEX_OHOS_H

#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

typedef struct {
    double width;
    double height;
    double depth;
} RatexOhosFallbackMetric;

/**
 * Callback from Rust into C++ to measure a non-KaTeX fallback Unicode scalar
 * (such as CJK or emoji) in base-size em units.
 * Return 1 if measured and written to out_metric, 0 to use RaTeX default metrics.
 */
typedef int (*RatexOhosMeasureGlyphFn)(
    void* user_data,
    uint32_t char_code,
    RatexOhosFallbackMetric* out_metric
);

typedef struct {
    void* user_data;
    void (*on_begin)(void* user_data, double width_em, double height_em, double depth_em, size_t item_count);
    void (*on_glyph)(
        void* user_data,
        double x,
        double y,
        double scale,
        const char* font_name,
        size_t font_len,
        uint32_t char_code,
        float r,
        float g,
        float b,
        float a
    );
    void (*on_line)(
        void* user_data,
        double x,
        double y,
        double width,
        double thickness,
        int dashed,
        float r,
        float g,
        float b,
        float a
    );
    void (*on_rect)(
        void* user_data,
        double x,
        double y,
        double width,
        double height,
        float r,
        float g,
        float b,
        float a
    );
    void (*on_path_begin)(
        void* user_data,
        double x,
        double y,
        int fill,
        float r,
        float g,
        float b,
        float a
    );
    void (*on_path_move_to)(void* user_data, double x, double y);
    void (*on_path_line_to)(void* user_data, double x, double y);
    void (*on_path_quad_to)(void* user_data, double x1, double y1, double x, double y);
    void (*on_path_cubic_to)(
        void* user_data,
        double x1,
        double y1,
        double x2,
        double y2,
        double x,
        double y
    );
    void (*on_path_close)(void* user_data);
    void (*on_path_end)(void* user_data);
} RatexOhosDrawCallbacks;

/**
 * Parse and lay out LaTeX, invoking callbacks for the resulting DisplayList.
 *
 * @return 0 on success, non-zero on error (writing a null-terminated UTF-8 message to err_buf).
 */
int ratex_ohos_render(
    const char* latex_utf8,
    size_t latex_len,
    int display_mode,
    float r,
    float g,
    float b,
    float a,
    RatexOhosMeasureGlyphFn measure_fn,
    void* measure_user_data,
    const RatexOhosDrawCallbacks* callbacks,
    char* err_buf,
    size_t err_buf_cap
);

#ifdef __cplusplus
}
#endif

#endif /* RATEX_OHOS_H */

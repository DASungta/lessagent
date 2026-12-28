use std::collections::{HashMap, HashSet};
use std::ffi::c_void;
use std::os::raw::{c_char, c_int};
use std::slice;
use std::sync::Arc;

use ratex_font::{get_char_metrics, FontId};
use ratex_layout::{
    layout, layout_with_fallback_metrics, to_display_list, validate_layout, FallbackGlyphMetrics,
    LayoutOptions,
};
use ratex_parser::parse;
use ratex_types::color::Color;
use ratex_types::display_item::DisplayItem;
use ratex_types::math_style::MathStyle;
use ratex_types::path_command::PathCommand;

#[repr(C)]
#[derive(Clone, Copy, Debug, Default)]
pub struct RatexOhosFallbackMetric {
    pub width: f64,
    pub height: f64,
    pub depth: f64,
}

pub type RatexOhosMeasureGlyphFn = Option<
    unsafe extern "C" fn(
        user_data: *mut c_void,
        char_code: u32,
        out_metric: *mut RatexOhosFallbackMetric,
    ) -> c_int,
>;

#[repr(C)]
pub struct RatexOhosDrawCallbacks {
    pub user_data: *mut c_void,
    pub on_begin: Option<
        unsafe extern "C" fn(
            user_data: *mut c_void,
            width_em: f64,
            height_em: f64,
            depth_em: f64,
            item_count: usize,
        ),
    >,
    pub on_glyph: Option<
        unsafe extern "C" fn(
            user_data: *mut c_void,
            x: f64,
            y: f64,
            scale: f64,
            font_name: *const c_char,
            font_len: usize,
            char_code: u32,
            r: f32,
            g: f32,
            b: f32,
            a: f32,
        ),
    >,
    pub on_line: Option<
        unsafe extern "C" fn(
            user_data: *mut c_void,
            x: f64,
            y: f64,
            width: f64,
            thickness: f64,
            dashed: c_int,
            r: f32,
            g: f32,
            b: f32,
            a: f32,
        ),
    >,
    pub on_rect: Option<
        unsafe extern "C" fn(
            user_data: *mut c_void,
            x: f64,
            y: f64,
            width: f64,
            height: f64,
            r: f32,
            g: f32,
            b: f32,
            a: f32,
        ),
    >,
    pub on_path_begin: Option<
        unsafe extern "C" fn(
            user_data: *mut c_void,
            x: f64,
            y: f64,
            fill: c_int,
            r: f32,
            g: f32,
            b: f32,
            a: f32,
        ),
    >,
    pub on_path_move_to: Option<unsafe extern "C" fn(user_data: *mut c_void, x: f64, y: f64)>,
    pub on_path_line_to: Option<unsafe extern "C" fn(user_data: *mut c_void, x: f64, y: f64)>,
    pub on_path_quad_to: Option<
        unsafe extern "C" fn(user_data: *mut c_void, x1: f64, y1: f64, x: f64, y: f64),
    >,
    pub on_path_cubic_to: Option<
        unsafe extern "C" fn(
            user_data: *mut c_void,
            x1: f64,
            y1: f64,
            x2: f64,
            y2: f64,
            x: f64,
            y: f64,
        ),
    >,
    pub on_path_close: Option<unsafe extern "C" fn(user_data: *mut c_void)>,
    pub on_path_end: Option<unsafe extern "C" fn(user_data: *mut c_void)>,
}

fn sanitize(v: f64) -> f64 {
    if v.is_finite() { v } else { 0.0 }
}

fn sanitize_f32(v: f32) -> f32 {
    if v.is_finite() { v.clamp(0.0, 1.0) } else { 0.0 }
}

fn write_error(err_buf: *mut c_char, err_buf_cap: usize, msg: &str) {
    if err_buf.is_null() || err_buf_cap == 0 {
        return;
    }
    let bytes = msg.as_bytes();
    let max_copy = err_buf_cap - 1;
    let mut len = bytes.len().min(max_copy);
    // Avoid splitting a multi-byte UTF-8 sequence.
    while len > 0 && !msg.is_char_boundary(len) {
        len -= 1;
    }
    unsafe {
        std::ptr::copy_nonoverlapping(bytes.as_ptr(), err_buf as *mut u8, len);
        *err_buf.add(len) = 0;
    }
}

fn collect_fallback_metrics(
    latex: &str,
    measure_fn: RatexOhosMeasureGlyphFn,
    measure_user_data: *mut c_void,
) -> Option<Arc<HashMap<char, FallbackGlyphMetrics>>> {
    let measure = measure_fn?;
    let mut seen = HashSet::new();
    let mut map = HashMap::new();
    for ch in latex.chars() {
        if ch.is_ascii() || !seen.insert(ch) {
            continue;
        }
        let code = ch as u32;
        if get_char_metrics(FontId::MainRegular, code).is_some()
            || get_char_metrics(FontId::MathItalic, code).is_some()
            || get_char_metrics(FontId::AmsRegular, code).is_some()
        {
            continue;
        }
        let mut out = RatexOhosFallbackMetric::default();
        let ok = unsafe { measure(measure_user_data, code, &mut out as *mut _) };
        if ok != 0
            && out.width.is_finite()
            && out.height.is_finite()
            && out.depth.is_finite()
            && out.width >= 0.0
            && out.height >= 0.0
            && out.depth >= 0.0
        {
            map.insert(
                ch,
                FallbackGlyphMetrics {
                    width: out.width,
                    height: out.height,
                    depth: out.depth,
                },
            );
        }
    }
    if map.is_empty() {
        None
    } else {
        Some(Arc::new(map))
    }
}

#[no_mangle]
pub unsafe extern "C" fn ratex_ohos_render(
    latex_utf8: *const c_char,
    latex_len: usize,
    display_mode: c_int,
    r: f32,
    g: f32,
    b: f32,
    a: f32,
    measure_fn: RatexOhosMeasureGlyphFn,
    measure_user_data: *mut c_void,
    callbacks: *const RatexOhosDrawCallbacks,
    err_buf: *mut c_char,
    err_buf_cap: usize,
) -> c_int {
    if latex_utf8.is_null() || callbacks.is_null() {
        write_error(err_buf, err_buf_cap, "null pointer argument");
        return 1;
    }
    if latex_len > 128 * 1024 {
        write_error(err_buf, err_buf_cap, "latex input exceeds size limit");
        return 1;
    }
    let bytes = slice::from_raw_parts(latex_utf8 as *const u8, latex_len);
    let latex = match std::str::from_utf8(bytes) {
        Ok(s) => s,
        Err(e) => {
            write_error(err_buf, err_buf_cap, &format!("invalid utf-8: {e}"));
            return 1;
        }
    };

    let nodes = match parse(latex) {
        Ok(n) => n,
        Err(e) => {
            write_error(err_buf, err_buf_cap, &format!("parse error: {e}"));
            return 2;
        }
    };

    let style = if display_mode != 0 {
        MathStyle::Display
    } else {
        MathStyle::Text
    };
    let color = Color::new(
        sanitize_f32(r),
        sanitize_f32(g),
        sanitize_f32(b),
        sanitize_f32(a),
    );
    let options = LayoutOptions::default().with_style(style).with_color(color);
    let fallback_metrics = collect_fallback_metrics(latex, measure_fn, measure_user_data);
    let layout_box = match fallback_metrics {
        Some(metrics) => layout_with_fallback_metrics(&nodes, &options, metrics),
        None => layout(&nodes, &options),
    };
    if let Err(e) = validate_layout(&layout_box) {
        write_error(err_buf, err_buf_cap, &e);
        return 3;
    }
    let dl = to_display_list(&layout_box);
    let cb = &*callbacks;
    let ud = cb.user_data;

    if let Some(on_begin) = cb.on_begin {
        on_begin(
            ud,
            sanitize(dl.width),
            sanitize(dl.height),
            sanitize(dl.depth),
            dl.items.len(),
        );
    }

    for item in &dl.items {
        match item {
            DisplayItem::GlyphPath {
                x,
                y,
                scale,
                font,
                char_code,
                color,
            } => {
                if let Some(on_glyph) = cb.on_glyph {
                    on_glyph(
                        ud,
                        sanitize(*x),
                        sanitize(*y),
                        sanitize(*scale),
                        font.as_ptr() as *const c_char,
                        font.len(),
                        *char_code,
                        sanitize_f32(color.r),
                        sanitize_f32(color.g),
                        sanitize_f32(color.b),
                        sanitize_f32(color.a),
                    );
                }
            }
            DisplayItem::Line {
                x,
                y,
                width,
                thickness,
                color,
                dashed,
            } => {
                if let Some(on_line) = cb.on_line {
                    on_line(
                        ud,
                        sanitize(*x),
                        sanitize(*y),
                        sanitize(*width),
                        sanitize(*thickness),
                        if *dashed { 1 } else { 0 },
                        sanitize_f32(color.r),
                        sanitize_f32(color.g),
                        sanitize_f32(color.b),
                        sanitize_f32(color.a),
                    );
                }
            }
            DisplayItem::Rect {
                x,
                y,
                width,
                height,
                color,
            } => {
                if let Some(on_rect) = cb.on_rect {
                    on_rect(
                        ud,
                        sanitize(*x),
                        sanitize(*y),
                        sanitize(*width),
                        sanitize(*height),
                        sanitize_f32(color.r),
                        sanitize_f32(color.g),
                        sanitize_f32(color.b),
                        sanitize_f32(color.a),
                    );
                }
            }
            DisplayItem::Path {
                x,
                y,
                commands,
                fill,
                color,
            } => {
                if let Some(on_path_begin) = cb.on_path_begin {
                    on_path_begin(
                        ud,
                        sanitize(*x),
                        sanitize(*y),
                        if *fill { 1 } else { 0 },
                        sanitize_f32(color.r),
                        sanitize_f32(color.g),
                        sanitize_f32(color.b),
                        sanitize_f32(color.a),
                    );
                }
                for cmd in commands {
                    match cmd {
                        PathCommand::MoveTo { x, y } => {
                            if let Some(f) = cb.on_path_move_to {
                                f(ud, sanitize(*x), sanitize(*y));
                            }
                        }
                        PathCommand::LineTo { x, y } => {
                            if let Some(f) = cb.on_path_line_to {
                                f(ud, sanitize(*x), sanitize(*y));
                            }
                        }
                        PathCommand::QuadTo { x1, y1, x, y } => {
                            if let Some(f) = cb.on_path_quad_to {
                                f(ud, sanitize(*x1), sanitize(*y1), sanitize(*x), sanitize(*y));
                            }
                        }
                        PathCommand::CubicTo {
                            x1,
                            y1,
                            x2,
                            y2,
                            x,
                            y,
                        } => {
                            if let Some(f) = cb.on_path_cubic_to {
                                f(
                                    ud,
                                    sanitize(*x1),
                                    sanitize(*y1),
                                    sanitize(*x2),
                                    sanitize(*y2),
                                    sanitize(*x),
                                    sanitize(*y),
                                );
                            }
                        }
                        PathCommand::Close => {
                            if let Some(f) = cb.on_path_close {
                                f(ud);
                            }
                        }
                    }
                }
                if let Some(on_path_end) = cb.on_path_end {
                    on_path_end(ud);
                }
            }
        }
    }

    0
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::ffi::CStr;

    #[derive(Default, Debug)]
    struct Capture {
        width: f64,
        height: f64,
        depth: f64,
        glyphs: usize,
        lines: usize,
        rects: usize,
        paths: usize,
        fonts: Vec<String>,
    }

    unsafe extern "C" fn on_begin(ud: *mut c_void, w: f64, h: f64, d: f64, _count: usize) {
        let cap = &mut *(ud as *mut Capture);
        cap.width = w;
        cap.height = h;
        cap.depth = d;
    }

    unsafe extern "C" fn on_glyph(
        ud: *mut c_void,
        _x: f64,
        _y: f64,
        _scale: f64,
        font_name: *const c_char,
        font_len: usize,
        _char_code: u32,
        _r: f32,
        _g: f32,
        _b: f32,
        _a: f32,
    ) {
        let cap = &mut *(ud as *mut Capture);
        cap.glyphs += 1;
        let s = std::str::from_utf8(slice::from_raw_parts(font_name as *const u8, font_len))
            .unwrap()
            .to_string();
        cap.fonts.push(s);
    }

    unsafe extern "C" fn on_line(
        ud: *mut c_void,
        _x: f64,
        _y: f64,
        _w: f64,
        _t: f64,
        _dashed: c_int,
        _r: f32,
        _g: f32,
        _b: f32,
        _a: f32,
    ) {
        let cap = &mut *(ud as *mut Capture);
        cap.lines += 1;
    }

    unsafe extern "C" fn on_rect(
        ud: *mut c_void,
        _x: f64,
        _y: f64,
        _w: f64,
        _h: f64,
        _r: f32,
        _g: f32,
        _b: f32,
        _a: f32,
    ) {
        let cap = &mut *(ud as *mut Capture);
        cap.rects += 1;
    }

    unsafe extern "C" fn on_path_begin(
        ud: *mut c_void,
        _x: f64,
        _y: f64,
        _fill: c_int,
        _r: f32,
        _g: f32,
        _b: f32,
        _a: f32,
    ) {
        let cap = &mut *(ud as *mut Capture);
        cap.paths += 1;
    }

    unsafe extern "C" fn measure_cjk(
        _ud: *mut c_void,
        _code: u32,
        out: *mut RatexOhosFallbackMetric,
    ) -> c_int {
        (*out).width = 1.05;
        (*out).height = 0.85;
        (*out).depth = 0.15;
        1
    }

    fn run(latex: &str, display: bool) -> Result<Capture, String> {
        let mut cap = Capture::default();
        let cb = RatexOhosDrawCallbacks {
            user_data: &mut cap as *mut Capture as *mut c_void,
            on_begin: Some(on_begin),
            on_glyph: Some(on_glyph),
            on_line: Some(on_line),
            on_rect: Some(on_rect),
            on_path_begin: Some(on_path_begin),
            on_path_move_to: None,
            on_path_line_to: None,
            on_path_quad_to: None,
            on_path_cubic_to: None,
            on_path_close: None,
            on_path_end: None,
        };
        let mut err = [0 as c_char; 256];
        let rc = unsafe {
            ratex_ohos_render(
                latex.as_ptr() as *const c_char,
                latex.len(),
                if display { 1 } else { 0 },
                0.1,
                0.1,
                0.1,
                1.0,
                Some(measure_cjk),
                std::ptr::null_mut(),
                &cb as *const _,
                err.as_mut_ptr(),
                err.len(),
            )
        };
        if rc == 0 {
            Ok(cap)
        } else {
            let msg = unsafe { CStr::from_ptr(err.as_ptr()) }
                .to_string_lossy()
                .into_owned();
            Err(msg)
        }
    }

    #[test]
    fn renders_fractions_scripts_roots_and_matrices() {
        let frac = run(r"\frac{-b \pm \sqrt{b^2 - 4ac}}{2a}", true).unwrap();
        assert!(frac.width > 5.0);
        assert!(frac.height > 1.0);
        assert!(frac.depth > 0.3);
        assert!(frac.glyphs >= 8);
        assert!(frac.lines >= 2);

        let complex = run(
            r"\boxed{\mathcal{L}(\theta_t) = \underbrace{\sum_{i=1}^{N} \left(y_i - \hat{y}_i\right)^2}_{\text{损失}}}",
            true,
        )
        .unwrap();
        assert!(complex.width > 8.0);
        assert!(complex.paths >= 1);
        assert!(complex.fonts.iter().any(|f| f == "Caligraphic-Regular"));
        assert!(complex.fonts.iter().any(|f| f == "CJK-Regular"));

        let cjk = run(r"\text{中}", false).unwrap();
        assert!((cjk.width - 1.05).abs() < 1e-6);
    }

    #[test]
    fn reports_error_on_invalid_latex() {
        let err = run(r"\frac{1}{", true).unwrap_err();
        assert!(err.contains("parse error"));
    }
}

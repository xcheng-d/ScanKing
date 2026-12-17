//! 调试工具：对指定图片跑黑白/黑字红章滤镜，输出结果并打印清晰度指标。
//! 用法: cargo run -p scanking-core --example bwred_debug -- <输入.jpg> <输出.png> [bw[:soft|classic|high]|bw_red]
use scanking_core::filters::{apply_filter_with_params, BwParams, Filter};

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let input = args.get(1).expect("缺少输入图片路径");
    let output = args.get(2).expect("缺少输出图片路径");
    let spec = args.get(3).map(String::as_str).unwrap_or("bw_red");
    let mut parts = spec.split(':');
    let filter = match parts.next().unwrap_or("bw_red") {
        "bw" => Filter::Bw,
        _ => Filter::BwRed,
    };
    let params = parts
        .next()
        .and_then(BwParams::from_preset)
        .unwrap_or_default();
    let img = image::open(input).expect("无法打开输入图片").to_rgb8();
    println!("输入尺寸: {}x{}  滤镜: {}", img.width(), img.height(), filter.name());

    let out = apply_filter_with_params(&img, filter, params);
    out.save(output).expect("保存失败");

    // ---- 清晰度指标（仅统计非红章像素）----
    let (w, h) = (out.width() as usize, out.height() as usize);
    let raw = out.as_raw();
    let mut white = 0u64;
    let mut black = 0u64;
    let mut soft = 0u64; // 中间灰（软边界/发灰文字）
    let mut red = 0u64;
    let mut gray_hist = [0u64; 256];
    let mut luma = vec![0u8; w * h];
    let mut is_red = vec![false; w * h];
    for i in 0..w * h {
        let (r, g, b) = (raw[i * 3], raw[i * 3 + 1], raw[i * 3 + 2]);
        if r > 200 && g < 60 && b < 60 {
            red += 1;
            is_red[i] = true;
            luma[i] = 255;
            continue;
        }
        gray_hist[r as usize] += 1;
        luma[i] = r;
        if r >= 250 {
            white += 1;
        } else if r <= 40 {
            black += 1;
        } else {
            soft += 1;
        }
    }
    let total = (w * h) as f64;
    println!(
        "像素分布: 纯白 {:.1}%  纯黑 {:.1}%  中间灰 {:.1}%  红章 {:.2}%",
        white as f64 / total * 100.0,
        black as f64 / total * 100.0,
        soft as f64 / total * 100.0,
        red as f64 / total * 100.0
    );
    // 中间灰像素的分位数（越小说明笔画越实、不"发灰"）
    let mut soft_vals: Vec<u8> = Vec::new();
    for (v, c) in gray_hist.iter().enumerate() {
        if v >= 41 && v <= 249 {
            for _ in 0..*c {
                soft_vals.push(v as u8);
            }
        }
    }
    if !soft_vals.is_empty() {
        soft_vals.sort_unstable();
        let med = soft_vals[soft_vals.len() / 2];
        let p10 = soft_vals[soft_vals.len() / 10];
        println!("中间灰像素亮度: 中位数 {}  P10 {}（越低文字越实）", med, p10);
    }

    // 边缘锐度：水平相邻像素灰度差 ≥ 100 的"硬边缘"占比（在所有边缘中）
    let mut hard_edges = 0u64;
    let mut all_edges = 0u64;
    let mut grad_sum = 0f64;
    for y in 0..h {
        for x in 0..w.saturating_sub(1) {
            if is_red[y * w + x] || is_red[y * w + x + 1] {
                continue;
            }
            let d = (luma[y * w + x] as i32 - luma[y * w + x + 1] as i32).abs();
            if d >= 20 {
                all_edges += 1;
                grad_sum += d as f64;
                if d >= 100 {
                    hard_edges += 1;
                }
            }
        }
    }
    if all_edges > 0 {
        println!(
            "边缘锐度: 硬边缘占比 {:.1}%  平均梯度 {:.0}（越高边缘越锐利）",
            hard_edges as f64 / all_edges as f64 * 100.0,
            grad_sum / all_edges as f64
        );
    }
    // 局部对比度：暗笔画(<128)与其 5px 邻域内亮背景(>200)的亮度差
    let mut contrast_sum = 0f64;
    let mut contrast_cnt = 0u64;
    for y in 3..h.saturating_sub(3) {
        for x in 3..w.saturating_sub(3) {
            let v = luma[y * w + x];
            if v >= 128 || is_red[y * w + x] {
                continue;
            }
            let mut bg = 0u32;
            let mut n = 0u32;
            for dy in -3i32..=3 {
                for dx in -3i32..=3 {
                    let nv = luma[(y as i32 + dy) as usize * w + (x as i32 + dx) as usize];
                    if nv > 200 {
                        bg += nv as u32;
                        n += 1;
                    }
                }
            }
            if n > 0 {
                contrast_sum += (bg / n) as f64 - v as f64;
                contrast_cnt += 1;
            }
        }
    }
    if contrast_cnt > 0 {
        println!(
            "笔画局部对比度: {:.0}/255（样本 {}，越高文字与背景分离越好）",
            contrast_sum / contrast_cnt as f64,
            contrast_cnt
        );
    }
}

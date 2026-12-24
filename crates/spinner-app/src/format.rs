fn js_round(x: f64) -> f64 {
    (x + 0.5).floor()
}

/// A number as JavaScript would print it.
pub fn js_number(x: f64) -> String {
    if !x.is_finite() {
        return "null".into();
    }
    if x == 0.0 {
        return "0".into();
    }
    let sci = format!("{x:e}");
    let (mantissa, exp) = sci.split_once('e').expect("exponent form");
    let exp: i32 = exp.parse().expect("integer exponent");
    if (-7..21).contains(&exp) {
        format!("{x}")
    } else {
        format!("{mantissa}e{}{exp}", if exp >= 0 { "+" } else { "" })
    }
}

/// `toFixed`: exact ties round away from zero (Rust's formatter rounds them to even).
fn to_fixed(x: f64, places: usize) -> String {
    let exact = format!("{:.60}", x.abs());
    let dot = exact.find('.').unwrap_or(exact.len());
    let next = exact.as_bytes()[dot + 1 + places];
    let mut digits: Vec<u8> = exact[..dot + 1 + places].bytes().collect();
    if next >= b'5' {
        let mut i = digits.len();
        loop {
            if i == 0 {
                digits.insert(0, b'1');
                break;
            }
            i -= 1;
            match digits[i] {
                b'.' => continue,
                b'9' => digits[i] = b'0',
                _ => {
                    digits[i] += 1;
                    break;
                }
            }
        }
    }
    let mut out = String::from_utf8(digits).expect("ascii digits");
    if places == 0 {
        out.pop();
    }
    if x < 0.0 {
        out.insert(0, '-');
    }
    out
}

pub fn format_num(n: f64) -> String {
    if !n.is_finite() {
        return "0".into();
    }
    let abs = n.abs();
    if abs >= 1e9 {
        to_fixed(n / 1e9, 2) + "B"
    } else if abs >= 1e6 {
        to_fixed(n / 1e6, 2) + "M"
    } else if abs >= 1e4 {
        to_fixed(n / 1e3, 1) + "K"
    } else if abs >= 100.0 {
        let mut s = js_number(js_round(n));
        let digits = s.trim_start_matches('-').len();
        if digits > 3 {
            s.insert(s.len() - 3, ',');
        }
        s
    } else {
        to_fixed(n, usize::from(abs != 0.0))
    }
}

pub fn format_duration(sec: f64) -> String {
    if !sec.is_finite() || sec <= 0.0 {
        return "0.0s".into();
    }
    if sec < 60.0 {
        return to_fixed(sec, 1) + "s";
    }
    let m = (sec / 60.0).floor() as u64;
    let s = (sec % 60.0).floor() as u64;
    if m < 60 {
        format!("{m}m {s:02}s")
    } else {
        format!("{}h {:02}m", m / 60, m % 60)
    }
}


#[cfg(test)]
mod tests {
    use super::*;

    // Expected values are what formatNum and formatDuration print in the web game.
    #[test]
    fn matches_web_formatting() {
        for (n, text) in [(0.0, "0"), (5.0, "5.0"), (99.95, "100.0"), (1234.0, "1,234"), (12_345.0, "12.3K"), (2_500_000.0, "2.50M")] {
            assert_eq!(format_num(n), text, "{n}");
        }
        for (s, text) in [(0.0, "0.0s"), (59.94, "59.9s"), (61.0, "1m 01s"), (3700.0, "1h 01m")] {
            assert_eq!(format_duration(s), text, "{s}");
        }
    }
}

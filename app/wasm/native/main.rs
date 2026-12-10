//! Native build of the photon loop of ../kernel.rs, for benchmarks (same source as the WebAssembly module).
//! Build (from app/wasm/native): rustc --edition=2021 -Copt-level=3 -Clto -Ccodegen-units=1 -Cpanic=abort main.rs -o kernel_native
//! Run: kernel_native INPUT.bin REPS [OUT.bin]
//! INPUT.bin: u64 count, then per kernel run: u64 length, that many f64 (little endian; the input of `arena`/`run`).
//! Prints one line per run: index, length, best and mean time over REPS runs in ns. OUT.bin (optional) gets the
//! tallies of the first repetition of every run (f64, back to back).
#![allow(static_mut_refs)]
#[path = "../kernel.rs"]
#[allow(dead_code)]
mod kernel;

use std::io::Write;
use std::time::Instant;

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let data = std::fs::read(&args[1]).expect("input file");
    let reps: usize = args[2].parse().expect("REPS");
    let mut out_file = args.get(3).map(|p| std::fs::File::create(p).expect("output file"));
    let rd_u64 = |pos: usize| u64::from_le_bytes(data[pos..pos + 8].try_into().unwrap()) as usize;
    let count = rd_u64(0);
    let mut pos = 8;
    for idx in 0..count {
        let len = rd_u64(pos);
        pos += 8;
        let vals: Vec<f64> = (0..len)
            .map(|i| f64::from_le_bytes(data[pos + 8 * i..pos + 8 * i + 8].try_into().unwrap()))
            .collect();
        pos += 8 * len;
        let nm = vals[22] as usize;
        let nt = 16 + 3 * nm + 3 * (2 * nm + 1);
        let mut best = u128::MAX;
        let mut total = 0u128;
        for r in 0..reps {
            let t0 = Instant::now();
            let tallies: Vec<f64> = unsafe {
                let p = kernel::arena(len);
                std::ptr::copy_nonoverlapping(vals.as_ptr(), p, len);
                let o = kernel::run();
                std::slice::from_raw_parts(o, nt).to_vec()
            };
            let dt = t0.elapsed().as_nanos();
            best = best.min(dt);
            total += dt;
            if r == 0 {
                if let Some(f) = out_file.as_mut() {
                    for v in &tallies {
                        f.write_all(&v.to_le_bytes()).unwrap();
                    }
                }
            }
        }
        println!("{} {} {} {}", idx, len, best, total / reps as u128);
    }
}

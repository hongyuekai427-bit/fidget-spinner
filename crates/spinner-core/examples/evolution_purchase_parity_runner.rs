use serde::Deserialize;
use serde_json::json;
use spinner_core::evolution_manufacturing_rules::{purchase_evolution, EvolutionManufacturingNode, EvolutionManufacturingSave};
use std::io::{self, BufRead};
#[derive(Deserialize)]
#[serde(rename_all="camelCase")]
struct Request { nodes: Vec<EvolutionManufacturingNode>, save: EvolutionManufacturingSave, evo_id: String, now_ms: f64 }
fn main(){for line in io::stdin().lock().lines(){let line=match line{Ok(v)=>v,Err(e)=>{eprintln!("{e}");std::process::exit(1)}};if line.trim().is_empty(){continue}let req:Request=match serde_json::from_str(&line){Ok(v)=>v,Err(e)=>{println!("{}",json!({"error":e.to_string()}));continue}};println!("{}",json!(purchase_evolution(&req.nodes,&req.save,&req.evo_id,req.now_ms)));}}

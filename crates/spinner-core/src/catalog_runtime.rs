//! Stable JSON boundary for native and WebAssembly hosts.
//!
//! The browser and Windows hosts both load the canonical catalog exported from
//! the existing TypeScript data files, then use this same runtime to evaluate
//! save snapshots. No game catalog is duplicated in Rust.

use crate::effective_stats::{
    compute_effective_stats, EffectiveStats, EffectiveStatsCatalog, EffectiveStatsSave,
};
use serde::{Deserialize, Serialize};
use std::fmt;

/// Owns the canonical content catalog for one running game instance.
#[derive(Debug, Clone)]
pub struct EffectiveStatsRuntime {
    catalog: EffectiveStatsCatalog,
}

#[derive(Debug)]
pub enum RuntimeError {
    InvalidCatalog(serde_json::Error),
    InvalidSave(serde_json::Error),
    InvalidOutput(serde_json::Error),
}

impl fmt::Display for RuntimeError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::InvalidCatalog(error) => write!(f, "invalid effective-stats catalog: {error}"),
            Self::InvalidSave(error) => write!(f, "invalid effective-stats save snapshot: {error}"),
            Self::InvalidOutput(error) => write!(f, "could not serialize effective stats: {error}"),
        }
    }
}

impl std::error::Error for RuntimeError {}

impl EffectiveStatsRuntime {
    /// Load the catalog JSON produced by the canonical TypeScript exporter.
    pub fn from_catalog_json(json: &str) -> Result<Self, RuntimeError> {
        let catalog = crate::effective_stats::parse_effective_stats_catalog(json)
            .map_err(RuntimeError::InvalidCatalog)?;
        Ok(Self { catalog })
    }

    /// Construct a runtime from an already parsed catalog.
    pub fn from_catalog(catalog: EffectiveStatsCatalog) -> Self {
        Self { catalog }
    }

    /// Borrow the loaded canonical catalog for diagnostics or host metadata.
    pub fn catalog(&self) -> &EffectiveStatsCatalog {
        &self.catalog
    }

    /// Compute effective stats from a typed save snapshot.
    pub fn compute(&self, save: &EffectiveStatsSave) -> Option<EffectiveStats> {
        compute_effective_stats(save, &self.catalog)
    }

    /// JSON-in/JSON-out boundary suitable for a thin browser or native adapter.
    pub fn compute_json(&self, save_json: &str) -> Result<String, RuntimeError> {
        let save: EffectiveStatsSave =
            serde_json::from_str(save_json).map_err(RuntimeError::InvalidSave)?;
        let result = self.compute(&save);
        serde_json::to_string(&result).map_err(RuntimeError::InvalidOutput)
    }
}

/// Serializable response envelope for hosts that prefer an explicit result key.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EffectiveStatsResponse {
    pub effective_stats: Option<EffectiveStats>,
}

#[cfg(test)]
mod tests {
    use super::*;

    const CATALOG_JSON: &str = r#"
    {
      "materials": [{
        "id": "test_material",
        "name": "Test material",
        "tier": 1,
        "density": 1.0,
        "stiffness": 1.0,
        "roughness": 0.5,
        "metalness": 0.0,
        "colorHex": 16777215,
        "accentHex": 16777215,
        "acousticPitch": 1.0,
        "acousticDamping": 1.0,
        "unlockCost": 0.0,
        "costCurrency": "spinPoints",
        "description": "",
        "tradeoff": "",
        "stats": {}
      }],
      "bearingUpgrades": {},
      "bodyUpgrades": {},
      "equipment": [],
      "evolutions": [],
      "research": [],
      "prestigeTiers": [],
      "prestigeUpgrades": [],
      "calibrations": [],
      "tunings": []
    }"#;

    #[test]
    fn runtime_loads_canonical_catalog_and_computes_from_json_save() {
        let runtime = EffectiveStatsRuntime::from_catalog_json(CATALOG_JSON)
            .expect("catalog should load");
        let result = runtime
            .compute_json(r#"{"selectedMaterialId":"test_material"}"#)
            .expect("save should compute");
        let decoded: Option<EffectiveStats> =
            serde_json::from_str(&result).expect("result should be valid JSON");

        let stats = decoded.expect("catalog contains a material");
        assert_eq!(stats.body_material.id, "test_material");
        assert_eq!(stats.mass_grams, 22.0);
    }

    #[test]
    fn runtime_loads_the_exported_game_catalog() {
        let json = include_str!("../data/effective_stats_catalog.json");
        let runtime = EffectiveStatsRuntime::from_catalog_json(json)
            .expect("exported TypeScript catalog should deserialize");
        assert!(!runtime.catalog().materials.is_empty());

        let result = runtime
            .compute_json(r#"{"selectedMaterialId":"__unknown_material__"}"#)
            .expect("default-like save should compute");
        let decoded: Option<EffectiveStats> =
            serde_json::from_str(&result).expect("result should be valid JSON");
        let stats = decoded.expect("exported catalog should contain materials");
        assert_eq!(stats.body_material.id, runtime.catalog().materials[0].id);
    }

    #[test]
    fn runtime_reports_invalid_catalog_and_save_separately() {
        assert!(matches!(
            EffectiveStatsRuntime::from_catalog_json("{"),
            Err(RuntimeError::InvalidCatalog(_))
        ));

        let runtime = EffectiveStatsRuntime::from_catalog_json(CATALOG_JSON).unwrap();
        assert!(matches!(
            runtime.compute_json("{"),
            Err(RuntimeError::InvalidSave(_))
        ));
    }
}

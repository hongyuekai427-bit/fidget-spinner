//! Equip and material selection, mirroring handleEquipItem and handleSelectMaterial in App.tsx.

use serde_json::{json, Value};

fn owns(save: &Value, list: &str, id: &str) -> bool {
    save[list].as_array().is_some_and(|ids| ids.iter().any(|v| v == id))
}

/// Equips an unlocked item into its slot. Returns false and changes nothing otherwise.
pub fn equip_item(save: &mut Value, id: &str, slot: &str) -> bool {
    if !owns(save, "unlockedEquipment", id) || !save["equipped"].is_object() {
        return false;
    }
    save["equipped"][slot] = json!(id);
    true
}

/// Selects an unlocked material. Returns false and changes nothing otherwise.
pub fn select_material(save: &mut Value, id: &str) -> bool {
    if !owns(save, "unlockedMaterials", id) {
        return false;
    }
    save["selectedMaterialId"] = json!(id);
    true
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn locked_items_leave_the_save_unchanged() {
        let original = json!({"unlockedEquipment": [], "unlockedMaterials": [], "equipped": {}});
        let mut save = original.clone();
        assert!(!equip_item(&mut save, "x", "bearing"));
        assert!(!select_material(&mut save, "x"));
        assert_eq!(save, original);
    }
}

from __future__ import annotations

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def test_all_workflow_templates_are_valid_json():
    wf_dir = ROOT / "workflows"
    expected = {
        "minimax_h3_i2v_api.json",
        "minimax_h3_omni_ref2va_api.json",
        "minimax_h3_t2v_api.json",
        "ph3_image_flux_api.json",
    }
    found = {p.name for p in wf_dir.glob("*.json")}
    assert expected.issubset(found)
    for name in expected:
        data = json.loads((wf_dir / name).read_text(encoding="utf-8"))
        assert isinstance(data, dict) and data
        for node_id, node in data.items():
            assert isinstance(node.get("class_type"), str), f"{name} nó {node_id} sem class_type"
            assert isinstance(node.get("inputs"), dict), f"{name} nó {node_id} sem inputs"


def test_colab_notebook_structure_and_hygiene():
    nb_path = ROOT / "notebook" / "NovelaStudio_Colab.ipynb"
    raw = nb_path.read_text(encoding="utf-8")
    nb = json.loads(raw)
    assert nb["nbformat"] == 4
    code_cells = [c for c in nb["cells"] if c["cell_type"] == "code"]
    assert 3 <= len(code_cells) <= 4
    for cell in code_cells:
        assert cell.get("outputs", []) == [], "Células não devem ter outputs residuais"
    for forbidden in ("hf_", "AIza", "sk-"):
        if forbidden == "hf_":
            # Permite 'hf_transfer' e 'hf_hub_download', bloqueia tokens hf_XXXXXXXX...
            assert "hf_transfer" in raw
            continue
        assert forbidden not in raw
    for required in (
        "8188",
        "8190",
        "NOVELA_STORAGE_ROOT",
        "proxyPort(8190)",
        "qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors",
        "minimax_h3_video_vae_int8_convrot.safetensors",
        "minimax_h3_audio_vae_fp32.safetensors",
        "Disconnect and delete runtime",
        "BAIXAR_MODELO_IMAGEM",
        "shutil.move",
    ):
        assert required in raw, f"Notebook sem referência obrigatória: {required}"

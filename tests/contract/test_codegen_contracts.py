"""Bidirectional contract parity and self-contained JSON Schema tests (Phase 48)."""

from __future__ import annotations

import dataclasses
import inspect
import json
import re
from pathlib import Path
from typing import Any

from main import Plugin
from py_modules.contracts.rpc import RPC_SPECS
from py_modules.contracts.settings import SettingsV2
from py_modules.core.config import DEFAULT_SETTINGS
from scripts.codegen import _parse_ts_locale

REPO_ROOT = Path(__file__).resolve().parents[2]
CONTRACTS_DIR = REPO_ROOT / "contracts"
TS_LOCALES_DIR = REPO_ROOT / "src" / "i18n" / "locales"
PY_LOCALES_DIR = REPO_ROOT / "py_modules" / "assets" / "locales"
FE_RPC_DIR = REPO_ROOT / "src" / "core" / "rpc"


def _collect_refs(node: Any, out: list[str]) -> None:
    if isinstance(node, dict):
        ref = node.get("$ref")
        if isinstance(ref, str):
            out.append(ref)
        for v in node.values():
            _collect_refs(v, out)
    elif isinstance(node, list):
        for item in node:
            _collect_refs(item, out)


def test_all_json_schemas_are_self_contained() -> None:
    schema_files = sorted(CONTRACTS_DIR.glob("*.schema.json"))
    assert len(schema_files) >= 6, f"Expected >=6 schema files, found {schema_files}"

    for schema_path in schema_files:
        doc = json.loads(schema_path.read_text(encoding="utf-8"))
        defs = doc.get("$defs") or doc.get("definitions") or {}
        refs: list[str] = []
        _collect_refs(doc, refs)

        for ref in refs:
            if ref.startswith("#/$defs/"):
                key = ref[len("#/$defs/") :]
                assert key in defs, f"{schema_path.name}: broken $ref {ref}"
            elif ref.startswith("#/definitions/"):
                key = ref[len("#/definitions/") :]
                assert key in defs, f"{schema_path.name}: broken $ref {ref}"
            else:
                raise AssertionError(f"{schema_path.name}: external or unsupported $ref {ref}")


def test_plugin_public_callables_match_rpc_specs_1_to_1() -> None:
    plugin_methods = {
        name: inspect.signature(obj)
        for name, obj in inspect.getmembers(Plugin)
        if not name.startswith("_") and callable(obj)
    }
    spec_names = set(RPC_SPECS.keys())
    plugin_names = set(plugin_methods.keys())

    missing = sorted(plugin_names - spec_names)
    extra = sorted(spec_names - plugin_names)
    assert not missing, f"Plugin methods missing from RPC_SPECS: {missing}"
    assert not extra, f"RPC_SPECS entries missing from Plugin: {extra}"

    for name in sorted(plugin_names):
        sig = plugin_methods[name]
        params = [p for p in sig.parameters.values() if p.name != "self"]
        spec = RPC_SPECS[name]

        assert len(params) == len(spec.args), (
            f"{name}: arity mismatch (Plugin={len(params)}, RPC_SPECS={len(spec.args)})"
        )

        for param, spec_type in zip(params, spec.args):
            ann = "" if param.annotation is inspect.Parameter.empty else str(param.annotation)
            if not ann and spec_type == "Any":
                continue

            py_null = (param.default is None) or ("None" in ann)
            sp_null = ("None" in spec_type) or (spec_type == "Any")
            assert py_null == sp_null, (
                f"{name}.{param.name}: nullability mismatch "
                f"(Plugin ann={ann!r} default={param.default!r} null={py_null}, "
                f"RPC_SPECS={spec_type!r} null={sp_null})"
            )

            if "list[float]" in ann:
                assert spec_type == "list[float]", (
                    f"{name}.{param.name}: type mismatch (Plugin={ann!r}, RPC_SPECS={spec_type!r})"
                )


def test_default_settings_covers_all_settings_v2_keys() -> None:
    missing_keys: list[str] = []
    null_factory_keys: list[str] = []

    for section_field in dataclasses.fields(SettingsV2):
        section_type = section_field.type
        if not dataclasses.is_dataclass(section_type):
            continue
        for leaf in dataclasses.fields(section_type):
            if leaf.name not in DEFAULT_SETTINGS:
                missing_keys.append(f"{section_field.name}.{leaf.name}")
                continue
            if leaf.default_factory is not dataclasses.MISSING:
                assert DEFAULT_SETTINGS[leaf.name] is not None or False, (
                    f"{leaf.name} has default_factory but DEFAULT_SETTINGS value is None"
                )
                if DEFAULT_SETTINGS[leaf.name] is None:
                    null_factory_keys.append(leaf.name)

    assert not missing_keys, f"SettingsV2 keys missing from DEFAULT_SETTINGS: {missing_keys}"
    assert not null_factory_keys, f"default_factory keys with None in DEFAULT_SETTINGS: {null_factory_keys}"


def test_rpc_schema_methods_match_rpc_specs() -> None:
    rpc_schema_path = CONTRACTS_DIR / "rpc.schema.json"
    doc = json.loads(rpc_schema_path.read_text(encoding="utf-8"))
    methods = doc.get("methods")
    assert isinstance(methods, dict), "contracts/rpc.schema.json must contain a 'methods' object"
    assert set(methods.keys()) == set(RPC_SPECS.keys()), (
        f"rpc.schema.json methods drift: "
        f"missing={sorted(set(RPC_SPECS) - set(methods))}, "
        f"extra={sorted(set(methods) - set(RPC_SPECS))}"
    )
    for name, spec in RPC_SPECS.items():
        entry = methods[name]
        assert entry["args"] == list(spec.args), f"methods[{name}].args mismatch"
        assert entry["return_type"] == spec.return_type, f"methods[{name}].return_type mismatch"


def test_i18n_ts_and_json_locales_are_in_sync() -> None:
    ts_files = sorted(TS_LOCALES_DIR.glob("*.ts"))
    json_files = sorted(PY_LOCALES_DIR.glob("*.json"))
    ts_stems = [p.stem for p in ts_files]
    json_stems = [p.stem for p in json_files]
    assert ts_stems == json_stems, f"Locale file mismatch: ts={ts_stems}, json={json_stems}"
    assert len(ts_files) >= 9, f"Expected >=9 locales, found {len(ts_files)}"

    for ts_path, json_path in zip(ts_files, json_files):
        ts_dict = _parse_ts_locale(ts_path)
        json_dict = json.loads(json_path.read_text(encoding="utf-8"))
        assert ts_dict == json_dict, (
            f"Locale drift detected between {ts_path.name} and {json_path.name}; "
            "run `pnpm run codegen` to regenerate."
        )


def _camel_to_snake(name: str) -> str:
    s1 = re.sub(r"(.)([A-Z][a-z]+)", r"\1_\2", name)
    return re.sub(r"([a-z0-9])([A-Z])", r"\1_\2", s1).lower()


def test_frontend_rpc_modules_have_no_invoke_ok_and_aligned_params() -> None:
    rpc_files = sorted(FE_RPC_DIR.glob("*.ts"))
    assert rpc_files, "Expected TypeScript files under src/core/rpc/"

    invoke_ok_hits: list[str] = []
    param_mismatches: list[str] = []
    plugin_methods = {
        name: [
            p.name
            for p in inspect.signature(obj).parameters.values()
            if p.name != "self"
        ]
        for name, obj in inspect.getmembers(Plugin)
        if not name.startswith("_") and callable(obj)
    }

    # JS/TS reserved words that cannot be used directly as parameter identifiers
    reserved_aliases = {("create_playlist", "public"): "is_public"}

    fn_re = re.compile(
        r"export\s+function\s+(\w+)\s*\(([^)]*)\)[^{]*\{\s*return\s+invokeValidated(?:<[^>]+>)?\([^,]+,\s*\"(\w+)\"",
        re.MULTILINE | re.DOTALL,
    )

    for path in rpc_files:
        text = path.read_text(encoding="utf-8")
        for m in re.finditer(r"\binvokeOk\s*\(", text):
            # Ignore the function definition itself inside base.ts
            if path.name == "base.ts" and "export function invokeOk" in text[max(0, m.start() - 25) : m.end() + 5]:
                continue
            line_no = text.count("\n", 0, m.start()) + 1
            invoke_ok_hits.append(f"{path.name}:{line_no}")

        if path.name in ("base.ts", "index.ts", "validators.ts"):
            continue

        for m in fn_re.finditer(text):
            fe_fn, raw_params, rpc_name = m.group(1), m.group(2), m.group(3)
            if rpc_name not in plugin_methods:
                continue
            be_params = plugin_methods[rpc_name]
            fe_params = []
            for part in raw_params.split(","):
                part = part.strip()
                if not part:
                    continue
                ident = part.split(":", 1)[0].split("=", 1)[0].rstrip("?").strip()
                if ident:
                    fe_params.append(_camel_to_snake(ident))
            expected = [reserved_aliases.get((rpc_name, p), p) for p in be_params]
            if fe_params != expected:
                param_mismatches.append(
                    f"{path.name}:{fe_fn} -> {rpc_name}: fe={fe_params}, be={expected}"
                )

    assert not invoke_ok_hits, f"Remaining invokeOk( call sites found: {invoke_ok_hits}"
    assert not param_mismatches, f"RPC parameter name mismatches: {param_mismatches}"

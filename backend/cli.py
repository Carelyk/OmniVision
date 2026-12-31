"""OmniVision headless CLI.

Run presets or saved recipes from PowerShell or WSL without opening the browser.

Examples:
    python backend/cli.py --list
    python backend/cli.py compress-pdf --input scan.pdf --out out
    python backend/cli.py ocr-pdf --input report.pdf --out out
    python backend/cli.py remove-bg --input photo.png --out out
    python backend/cli.py strip-metadata --input form.pdf --out out
    python backend/cli.py save-to-obsidian --input scan.png --title "Scan 2026-12-31"
    python backend/cli.py recipe --recipe my-recipe.json --input photo.jpg --out out
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from presets import PRESETS, PRESET_HELP, run_preset  # noqa: E402


def _write_output(result: dict, out_dir: Path | None) -> Path | None:
    if out_dir is None:
        return None
    out_dir.mkdir(parents=True, exist_ok=True)
    target = out_dir / result["filename"]
    target.write_bytes(result["bytes"])
    return target


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="omnivision-cli", description="OmniVision headless preset and recipe runner")
    parser.add_argument("preset", nargs="?", help="Preset name, 'recipe', or omit with --list")
    parser.add_argument("--list", action="store_true", help="List available presets")
    parser.add_argument("--input", "-i", help="Input file path")
    parser.add_argument("--out", "-o", help="Output directory (defaults to current directory)")
    parser.add_argument("--title", default="", help="Note title for save-to-obsidian")
    parser.add_argument("--recipe", help="Path to a recipe JSON file for the 'recipe' command")
    args = parser.parse_args(argv)

    if args.list or not args.preset:
        print("OmniVision presets:")
        for name in PRESETS:
            print(f"  {name:18s} {PRESET_HELP[name]}")
        return 0

    if not args.input:
        parser.error("--input is required")
    input_path = Path(args.input).expanduser()
    if not input_path.is_file():
        print(f"Input file not found: {input_path}", file=sys.stderr)
        return 2
    data = input_path.read_bytes()
    out_dir = Path(args.out).expanduser() if args.out else Path.cwd()

    if args.preset == "recipe":
        if not args.recipe:
            parser.error("--recipe is required for the recipe command")
        recipe = json.loads(Path(args.recipe).expanduser().read_text(encoding="utf-8"))
        result = _run_recipe(recipe, data, input_path.name)
    else:
        result = run_preset(args.preset, data, filename=input_path.name, title=args.title)

    target = _write_output(result, out_dir)
    print(f"[{args.preset}] wrote {target} ({len(result['bytes'])} bytes)")
    for note in result.get("notes", []):
        print(f"  note: {note}")
    if result.get("note"):
        print(f"  obsidian: {result['note'].get('uri', '')}")
    return 0


def _run_recipe(recipe: dict, data: bytes, filename: str) -> dict:
    from presets import apply_recipe_image, apply_recipe_pdf

    if (filename or "").lower().endswith(".pdf"):
        return apply_recipe_pdf(data, filename, recipe)
    return apply_recipe_image(data, filename, recipe)


if __name__ == "__main__":
    raise SystemExit(main())

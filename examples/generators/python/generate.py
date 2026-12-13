#!/usr/bin/env python3
"""Example external generator for pinmapr: renders a Jinja2 template with the generator context.

Usage (from pinmapr.codegen.yaml):
    command: python3 ../generators/python/generate.py {context} {output}

pinmapr replaces {context} with the path of a JSON file that follows contracts/context-1.schema.json
and {output} with the file to write. Requirements: see requirements.txt (Jinja2).
"""
import json
import pathlib
import sys

from jinja2 import Environment, FileSystemLoader, StrictUndefined


def main() -> int:
    if len(sys.argv) not in (3, 4):
        print("usage: generate.py <context.json> <output> [template]", file=sys.stderr)
        return 2
    context = json.loads(pathlib.Path(sys.argv[1]).read_text(encoding="utf-8"))
    template_name = sys.argv[3] if len(sys.argv) == 4 else "pins_table.h.j2"
    env = Environment(
        loader=FileSystemLoader(pathlib.Path(__file__).parent / "templates"),
        undefined=StrictUndefined,
        keep_trailing_newline=True,
        trim_blocks=True,
        lstrip_blocks=True,
    )
    text = env.get_template(template_name).render(**context)
    # Generated files use LF on every platform.
    pathlib.Path(sys.argv[2]).write_bytes(text.encode("utf-8"))
    return 0


if __name__ == "__main__":
    sys.exit(main())

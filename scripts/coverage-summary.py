"""Prints one Markdown line with the line coverage of a service, and fails below 80%.

Usage: coverage-summary.py <name> <folder with lcov.info or a Cobertura XML file>
"""

import sys
import xml.etree.ElementTree as ElementTree
from pathlib import Path


def line_coverage(folder: Path) -> float:
    lcov = folder / "lcov.info"
    if lcov.exists():
        lines = lcov.read_text().splitlines()
        found = sum(int(line[3:]) for line in lines if line.startswith("LF:"))
        hit = sum(int(line[3:]) for line in lines if line.startswith("LH:"))
        return hit / found
    report = next(iter([*folder.glob("coverage.xml"), *folder.rglob("*.cobertura.xml")]), None)
    if report is None:
        sys.exit(f"No coverage report was found in {folder}.")
    return float(ElementTree.parse(report).getroot().attrib["line-rate"])


MINIMUM = 0.8

name, folder = sys.argv[1:]
coverage = line_coverage(Path(folder))
print(f"**{name}**: {coverage:.1%} of lines are covered by tests")
if coverage < MINIMUM:
    sys.exit(f"The coverage of {name} is below {MINIMUM:.0%}.")

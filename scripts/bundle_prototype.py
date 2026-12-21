#!/usr/bin/env python3
"""Build the portable preview and browser test pages from the Hermes prototype."""
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BUILD = ROOT / 'build'
TEXT = (ROOT / 'prototype' / 'plugin.mjs').read_text(encoding='utf-8')
START, END = '// CORE START\n', '// CORE END'
assert TEXT.count(START) == TEXT.count(END) == 1, 'Expected one editor core'
CORE = TEXT.split(START, 1)[1].split(END, 1)[0]
assert '[truncated]' not in CORE

BUILD.mkdir(exist_ok=True)
(BUILD / 'preview.html').write_text(
    '<!doctype html><html lang="en"><meta charset="utf-8">'
    '<meta name="viewport" content="width=device-width, initial-scale=1">'
    '<title>Vector Studio</title><style>body{margin:0}#studio{height:100dvh}</style>'
    '<main id="studio"></main><script>\n' + CORE +
    '\nmountStudio(document.getElementById("studio"));\n</script></html>',
    encoding='utf-8',
)
(BUILD / 'test-module.mjs').write_text(
    CORE + '\nexport {parseSVG, editSVG, serializeSVG, SAMPLE, mountStudio, repeatSVG, makeMandala, exportSVG, inspectLaser,parseCurve,dragCurve,curveText,parseGcode,resizeDocument,splitCurve,changeNode};',
    encoding='utf-8',
)
for test in (ROOT / 'tests').glob('test-*.html'):
    (BUILD / test.name).write_text(test.read_text(encoding='utf-8'), encoding='utf-8')
print(BUILD / 'preview.html')

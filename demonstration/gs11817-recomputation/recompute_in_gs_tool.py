"""Recompute the GS11817 second-period result in Gold Standard's own emission-reduction tool.

The public GS11817 record holds the MECD v1.1 Method 2 tool ("431.2 V1.1 MECD ER
calculation tool") as filled in for the first monitoring period. It was exported from
Google Sheets, so 93 of its formulas are wrapped as IFERROR(__xludf.DUMMYFUNCTION("+expr"),
cached value). Other spreadsheet programs cannot evaluate the wrapper and would return the
cached value whatever the inputs. This script:

1. replaces each wrapper with the formula it wraps, unchanged;
2. sets the inputs that the second-period monitoring report changed (the yellow cells);
3. adds a sheet "MP2" that applies the tool's own per-row formulas (sheet "Verification",
   columns I, J and L) to the device total from the Hedera record;
4. recalculates the workbook in LibreOffice and prints the results.

The tool itself is not redistributed. Download it from the GS11817 page of the Gold
Standard assurance platform and pass its path.

Usage:
  python3 recompute_in_gs_tool.py "<path to UPDATED_ GS 11817 Method 2 ... BD.xlsx>" <outdir>
"""

import re
import shutil
import subprocess
import sys
from pathlib import Path

import openpyxl
from openpyxl.worksheet.formula import ArrayFormula

WRAPPED = re.compile(r'^=IFERROR\(__xludf\.DUMMYFUNCTION\("\+?(.*)"\),.*\)$', re.S)

# Device total for the period, Hedera mainnet device list 1774179241.748917704 (kWh).
DEVICE_TOTAL_KWH = 675044.94

# Two parameter sets. "MR" follows the parameter tables of the second-period monitoring
# report. "Digital record" follows the monitoring-report credential on Hedera
# (1774179365.862960000), which carries fuel amounts to 4 decimals and grid losses of 10.06%.
SCENARIOS = {
    "MR": {
        ("BE", "F14"): 3.04801, ("BE", "F15"): 0.11562, ("BE", "F16"): 0.17523,
        ("BE", "F24"): 0.0, ("BE", "F25"): 0.0, ("BE", "F30"): 0.0480,
        ("PE", "F29"): 0.100613,
    },
    "Digital record": {
        ("BE", "F14"): 3.048, ("BE", "F15"): 0.1156, ("BE", "F16"): 0.1752,
        ("BE", "F24"): 0.0, ("BE", "F25"): 0.0, ("BE", "F30"): 0.0480,
        ("PE", "F29"): 0.1006,
    },
}


def unwrap(wb):
    n = 0
    for ws in wb.worksheets:
        for row in ws.iter_rows():
            for c in row:
                if isinstance(c.value, str):
                    m = WRAPPED.match(c.value)
                    if m:
                        c.value = "=" + m.group(1).replace('""', '"')
                        n += 1
                elif isinstance(c.value, ArrayFormula):
                    c.value = c.value.text
    return n


def build(tool, outdir, name, values):
    wb = openpyxl.load_workbook(tool)
    n = unwrap(wb)
    for (sheet, cell), v in values.items():
        wb[sheet][cell] = v
    ws = wb.create_sheet("MP2")
    rows = [
        ("Device total, kWh (Hedera device list)", DEVICE_TOTAL_KWH),
        ("EG, MWh", "=B1/1000"),
        ("EF_b,input, tCO2e/TJ (BE!F12)", "=BE!F12"),
        ("SC_b / SC_p (BE!F61 / BE!F62)", "=BE!F61/BE!F62"),
        ("BE, tCO2e (as Verification!I8)", "=B2*(BE!$F$61/BE!$F$62)*BE!$F$63*BE!$F$60"),
        ("PE, tCO2e (as Verification!J8)", "=(B2*PE!$F$28)*(1+PE!$F$29)"),
        ("LE, tCO2e", 0),
        ("ER, tCO2e (as Verification!L8)", "=B5-B6-B7"),
        ("Credits (ROUNDDOWN, as ERs!G8)", "=ROUNDDOWN(B8,0)"),
    ]
    for i, (label, value) in enumerate(rows, start=1):
        ws.cell(row=i, column=1, value=label)
        ws.cell(row=i, column=2, value=value)
    src = outdir / f"gs-tool-{name.replace(' ', '-').lower()}.xlsx"
    wb.save(src)
    calc = outdir / "recalculated"
    calc.mkdir(exist_ok=True)
    subprocess.run(["soffice", "--headless", "--calc", "--convert-to", "xlsx", "--outdir", str(calc), str(src)],
                   check=True, capture_output=True)
    out = openpyxl.load_workbook(calc / src.name, data_only=True)["MP2"]
    return n, {out.cell(row=i, column=1).value: out.cell(row=i, column=2).value for i in range(1, len(rows) + 1)}


def main():
    tool, outdir = Path(sys.argv[1]), Path(sys.argv[2])
    outdir.mkdir(parents=True, exist_ok=True)
    if not shutil.which("soffice"):
        sys.exit("LibreOffice (soffice) is needed to recalculate the workbook.")
    for name, values in SCENARIOS.items():
        n, res = build(tool, outdir, name, values)
        print(f"== {name} ({n} wrapped formulas restored)")
        for k, v in res.items():
            print(f"  {k}: {v}")


if __name__ == "__main__":
    main()

#!/usr/bin/env python3
"""Extract the MECD v2.0 calculation blocks from the pinned commit of the Guardian repository.

Usage, from the package root:

    python3 demonstration/mecd-v2.0-implementation/extract.py [path to a local clone]

The clone defaults to ~/projects/guardian. The script reads MECD-v2.0.policy at the pinned
commit with `git show`, so nothing in the clone is checked out, committed or modified. The
policy file is a zip archive; it is opened in memory and only policy.json is read. The
`expression` field of each custom-logic block that the demonstration runs is written to
extracted/<tag>.js byte for byte, and extracted/MANIFEST.json records the commit, the
hashes of the policy file, of policy.json and of every extracted file.

run.js does not need the clone. It checks the extracted files against MANIFEST.json before
running, so a changed block is caught.
"""

import hashlib
import io
import json
import subprocess
import sys
import zipfile
from pathlib import Path

COMMIT = "f30be5b023d64e45dc591c6b7a4079e3b371359c"
REPOSITORY = "https://github.com/hashgraph/guardian"
BRANCH = "develop"
POLICY_DIR = "Methodology Library/Gold Standard/Metered Energy Cooking/MECD v2.0"
POLICY_FILE = POLICY_DIR + "/MECD-v2.0.policy"

# Blocks the demonstration runs, and why.
USED = {
    "pp_er_calcs": (
        "The emission-reduction calculation for Methods 1 to 3. It holds every methodology "
        "equation, the meter-error adjustment and the per-device gap rule."
    ),
    "prepare_monitoring_report": (
        "Assembles the monitoring report. It is the only block that reads device-level MRV "
        "rows (device_id, date_from, date_to, eg_p_d_y), which it sums into total_usage."
    ),
}

# Blocks reviewed and not run, and why.
NOT_USED = {
    "calculate_report_fields": (
        "Copies computed values into report fields and rounds them for display. It contains "
        "no methodology equation and reads no device-level data."
    ),
    "admin_change_recipient_to_pp": (
        "Changes the recipient of the verification report document. No calculation."
    ),
}


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def main() -> None:
    clone = Path(sys.argv[1] if len(sys.argv) > 1 else "~/projects/guardian").expanduser()
    out = Path(__file__).resolve().parent / "extracted"
    out.mkdir(exist_ok=True)

    commit = subprocess.run(
        ["git", "-C", str(clone), "rev-parse", COMMIT + "^{commit}"],
        check=True, capture_output=True, text=True,
    ).stdout.strip()
    if commit != COMMIT:
        sys.exit(f"commit mismatch: {commit}")
    commit_date = subprocess.run(
        ["git", "-C", str(clone), "show", "-s", "--format=%cI", COMMIT],
        check=True, capture_output=True, text=True,
    ).stdout.strip()

    policy_bytes = subprocess.run(
        ["git", "-C", str(clone), "show", f"{COMMIT}:{POLICY_FILE}"],
        check=True, capture_output=True,
    ).stdout
    with zipfile.ZipFile(io.BytesIO(policy_bytes)) as z:
        policy_json_bytes = z.read("policy.json")
    policy = json.loads(policy_json_bytes)

    blocks = {}

    def walk(block):
        if block.get("blockType") == "customLogicBlock":
            blocks[block["tag"]] = block
        for child in block.get("children") or []:
            walk(child)

    walk(policy["config"])
    expected_tags = set(USED) | set(NOT_USED)
    if set(blocks) != expected_tags:
        sys.exit(f"custom-logic blocks differ from those reviewed: {sorted(blocks)}")

    files = {}
    for tag, purpose in USED.items():
        data = blocks[tag]["expression"].encode("utf-8")
        (out / f"{tag}.js").write_bytes(data)
        files[f"{tag}.js"] = {
            "tag": tag,
            "block_id": blocks[tag].get("id"),
            "output_schema": blocks[tag].get("outputSchema"),
            "purpose": purpose,
            "bytes": len(data),
            "sha256": sha256(data),
        }

    manifest = {
        "implementation": "MECD v2.0 digital methodology (Guardian policy), source key MECD-2.0-IMPL",
        "repository": REPOSITORY,
        "branch": BRANCH,
        "commit": COMMIT,
        "commit_date": commit_date,
        "policy_file": POLICY_FILE,
        "policy_file_sha256": sha256(policy_bytes),
        "policy_json_sha256": sha256(policy_json_bytes),
        "policy_name": policy.get("name"),
        "extraction": (
            "git show <commit>:<policy_file>, opened as a zip in memory; policy.json parsed; "
            "the expression field of each customLogicBlock written byte for byte as UTF-8."
        ),
        "extracted": files,
        "reviewed_not_run": {
            tag: {"block_id": blocks[tag].get("id"), "reason": reason,
                  "sha256_of_expression": sha256(blocks[tag]["expression"].encode("utf-8"))}
            for tag, reason in NOT_USED.items()
        },
    }
    (out / "MANIFEST.json").write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n")
    for name, f in files.items():
        print(f"{name}: {f['bytes']} bytes, sha256 {f['sha256']}")
    print(f"policy file sha256 {manifest['policy_file_sha256']}")


if __name__ == "__main__":
    main()

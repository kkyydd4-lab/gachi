"""문해력 진단평가 빌더.

    python scripts/build_assessment.py data/assessments/2026-r1-elem34.json --check
    python scripts/build_assessment.py data/assessments/2026-r1-elem34.json

--check 는 검증만 하고 PDF를 만들지 않는다. 검증 실패(ERROR)면 PDF를 만들지 않는다.
회차를 새로 만들 때 이 파일과 scripts/lib/ 는 건드리지 않는다. JSON만 추가하면 된다.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

# Windows 콘솔 기본 코드페이지(cp949)에서 '—' 같은 문자가 깨지지 않게 한다.
for _stream in (sys.stdout, sys.stderr):
    try:
        _stream.reconfigure(encoding="utf-8", errors="replace")
    except AttributeError:
        pass

from lib.validate_assessment import format_report, validate

ROOT = Path(__file__).resolve().parents[1]
PDF_DIR = ROOT / "output" / "pdf"
REPORT_DIR = ROOT / "output" / "reports"


def build(path: Path, *, check_only: bool, force: bool) -> int:
    doc = json.loads(path.read_text(encoding="utf-8"))
    result = validate(doc)

    print(f"\n[검증] {path.name}")
    print(format_report(result))

    if not result.ok and not force:
        print(f"\n검증 실패: ERROR {len(result.errors)}건. --force 로 무시할 수 있습니다.")
        return 1
    if check_only:
        return 0

    from lib import literacy_render as R  # reportlab은 렌더링할 때만 필요하다

    PDF_DIR.mkdir(parents=True, exist_ok=True)
    REPORT_DIR.mkdir(parents=True, exist_ok=True)
    student = PDF_DIR / f"{doc['id']}_학생용.pdf"
    teacher = PDF_DIR / f"{doc['id']}_교사용.pdf"

    R.register_fonts()
    st = R.styles()
    R.build_student(doc, st, student)
    R.build_teacher(doc, st, teacher)

    titles = [p["title"] for p in doc["passages"]]
    ok_s, chars_s = R.text_extract_ok(student, titles)
    ok_t, chars_t = R.text_extract_ok(teacher, titles)
    report = REPORT_DIR / f"{doc['id']}_검증보고서.md"
    report.write_text(
        f"# {doc['title']} 검증 보고서\n\n"
        f"- 학생용: `{student}` ({R.page_count(student)}쪽, "
        f"텍스트 추출 {'통과' if ok_s else '확인 필요'} / {chars_s}자)\n"
        f"- 교사용: `{teacher}` ({R.page_count(teacher)}쪽, "
        f"텍스트 추출 {'통과' if ok_t else '확인 필요'} / {chars_t}자)\n"
        f"- 통계: {result.stats}\n"
        f"- ERROR {len(result.errors)}건 / WARN {len(result.warnings)}건\n\n"
        + ("## 경고\n\n" + "\n".join(f"- {w}" for w in result.warnings) + "\n"
           if result.warnings else ""),
        encoding="utf-8",
    )
    print(f"\n{student}\n{teacher}\n{report}")
    return 0


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("path", type=Path)
    ap.add_argument("--check", action="store_true", help="검증만 수행")
    ap.add_argument("--force", action="store_true", help="ERROR 무시하고 PDF 생성")
    args = ap.parse_args()
    return build(args.path, check_only=args.check, force=args.force)


if __name__ == "__main__":
    raise SystemExit(main())

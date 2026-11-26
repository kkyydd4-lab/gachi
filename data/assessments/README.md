# 진단평가 회차 JSON 스키마

한 회차 = JSON 파일 하나. **렌더링 코드는 생성하지 않는다.** PDF는 `scripts/lib/literacy_render.py`가 만든다.

```bash
python scripts/build_assessment.py data/assessments/<id>.json --check   # 검증만
python scripts/build_assessment.py data/assessments/<id>.json           # 검증 + PDF
```

```jsonc
{
  "id": "2026-r2-elem34",              // 파일명과 같게. PDF 이름이 된다
  "title": "초3·4 문해력 진단평가 2회차",
  "gradeGroup": "초등 3·4학년",
  "round": 2,
  "edition": "개정 6판",               // 선택. 쪽 아래 꼬리말에 붙는다
  "recommendedMinutes": 50,

  "passages": [                        // 정확히 4편: 문학 / 과학(또는 수학) / 사회·역사 / 예술
    {
      "area": "문학",
      "title": "지문 제목",
      "range": "1~5번",
      "paragraphs": ["문단1", "문단2", "문단3", "문단4"],   // 4~5문단, 합쳐 600~800자(공백 포함)
      "questions": [
        {
          "n": 1,
          "type": "choice",            // 지문 안에서는 항상 "choice"
          "skill": "문맥적 어휘 이해",   // 지문 안에서 5문항이 서로 달라야 한다
          // 다섯 기능: 어휘·사실·추론·문단관계·비판적용
          "area": "어휘·문장 이해",      // 필수. 지문 5문항이 표준 5기능을 한 번씩 덮어야 한다
          "level": "기본",              // 기본 | 보통 | 도전 — 20문항 기준 6/9/5
          "linked": false,             // 두 문장·두 문단을 연결해야 풀리면 true (지문당 2개 이상)
          "stem": "발문",
          "options": ["①", "②", "③", "④", "⑤"],  // 5개. 길이 편차 12자 이하
          "answer": 3,                 // 1~5. 전체에서 각 번호 4회, 3연속 금지
          "evidence": "정답 근거 한 줄",  // 필수
          "explain": "해설 한 줄"        // 선택
        },
        // 지문마다 5문항 모두 "choice". 서술형은 아래 writing 2문항뿐이다.
      ]
    }
  ],

  "writing": [                         // 정확히 2문항 (21, 22번)
    {
      "n": 21,
      "title": "문학 글쓰기",
      "prompt": "… 근거를 두 가지 이상 골라 4~5문장으로 쓰세요.",  // 분량 조건 + 근거 조건 필수
      "guide": "답안 확인 포인트",
      "rubric": "채점 기준",
      "lines": 7                       // 학생용 답안 줄 수
    }
  ]
}
```

`<b>…</b>`, `<u>…</u>` 같은 간단한 인라인 태그를 지문·발문·선택지에서 쓸 수 있다(reportlab 마크업).
부정 발문의 부정어는 `<u>`로 표시한다. 발문 전체가 이미 굵은 글씨여서 `<b>`는 보이지 않는다.

검증 기준값은 `scripts/lib/assessment_spec.py`에 있다. 기준을 바꿀 때는 그 파일만 고친다.

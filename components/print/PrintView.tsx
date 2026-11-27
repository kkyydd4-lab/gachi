import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { Asset, GradeGroupType, LearningSession, Question } from '../../types';
import { AssetService, LearningSessionService } from '../../services/api';
import { SAMPLE_ASSETS, SAMPLE_SESSION } from './sampleData';
import { plainQuestionText } from '../../utils/questionText';
import '../../src/print.css';

type PrintMode = 'paper' | 'answer' | 'key';

const CIRCLED = ['①', '②', '③', '④', '⑤'] as const;

// A4 기준 치수 (mm). .sheet 의 padding, @page margin과 반드시 일치해야 한다.
// 인쇄 가능한 높이 = A4 297mm - @page 위아래 여백(14/12mm).
// 그중 아래 12mm는 꼬리말(차시명·쪽번호) 자리로 비워 둔다.
const PAGE_HEIGHT_MM = 297 - 14 - 12;
const FOOTER_RESERVE_MM = 12;
const COL_HEIGHT_MM = PAGE_HEIGHT_MM - FOOTER_RESERVE_MM;


const GRADE_TIME_LIMITS: Record<GradeGroupType, number> = {
    '초등 저학년': 20,
    '초등 중학년': 25,
    '초등 고학년': 30,
    '중등': 40,
};

interface NumberedQuestion extends Question {
    no: number;
}

/** 쪽에 담기는 최소 단위. 이 단위는 페이지 중간에서 쪼개지지 않는다. */
interface Block {
    key: string;
    node: React.ReactNode;
    /** 문항 블록만 균형 배분 대상이다 (지문·머리말은 절대 뒤로 밀지 않는다) */
    isQuestion?: boolean;
}

/**
 * 지문 마크업을 인쇄용으로 렌더링한다.
 * 화면용(utils/renderPassageContent)은 색상 위주라 흑백 인쇄에서 구분이 사라지므로,
 * 인쇄에서는 밑줄·테두리 같은 형태로만 표현한다. 인식하는 문법은 동일하다.
 */
const renderInline = (text: string): React.ReactNode[] => {
    const pattern = /(\[밑줄:.*?\]|\[문장밑줄:.*?\]|\[빈칸\]|[㉠-㉯]|[ⓐ-ⓔ]|\(   \)|\(  [ㄱ-ㅎ]  \)|\(  [㉠-㉯]  \))/g;

    return text.split(pattern).map((part, i) => {
        if (part.startsWith('[밑줄:')) {
            return <span key={i} className="pr-underline">{part.match(/\[밑줄:(.*?)\]/)?.[1]}</span>;
        }
        if (part.startsWith('[문장밑줄:')) {
            return <span key={i} className="pr-sentence-underline">{part.match(/\[문장밑줄:(.*?)\]/)?.[1]}</span>;
        }
        if (part === '[빈칸]' || part === '(   )') {
            return <span key={i} className="pr-gap">빈칸</span>;
        }
        if (/^[㉠-㉩]$/.test(part) || /^[ⓐ-ⓔ]$/.test(part)) {
            return <span key={i} className="pr-marker">{part}</span>;
        }
        if (/^[㉪-㉯]$/.test(part) || part.match(/\(\s*[ㄱ-ㅎ㉠-㉯]\s*\)/)) {
            return <span key={i} className="pr-gap-box">{part}</span>;
        }
        return part;
    });
};

/** 지문을 문단 단위로 렌더링한다 (문단 사이 여백과 첫 줄 들여쓰기를 주기 위함) */
const renderPrintPassage = (content: string): React.ReactNode[] =>
    (content || '')
        .split('\n')
        .filter(p => p.trim())
        .map((para, i) => <p className="pr-para" key={i}>{renderInline(para)}</p>);

/** 선택지 길이에 따라 배치 열 수를 정한다 */
const optionColumns = (options: string[]): 1 | 2 | 5 => {
    const longest = options.reduce((m, o) => Math.max(m, (o || '').length), 0);
    if (longest <= 6) return 5;
    if (longest <= 20) return 2;
    return 1;
};

const QuestionBlock: React.FC<{ q: NumberedQuestion }> = ({ q }) => {
    const options = Array.isArray(q.options) ? q.options : [];
    const oc = optionColumns(options);

    return (
        <div className="pr-q">
            <div className="pr-q-head">
                <span className="pr-q-no">{q.no}.</span>
                <span>{plainQuestionText(q.question)}</span>
            </div>

            {q.context?.content && (
                <div className="pr-q-context">
                    <div className="pr-q-context-label">&lt; 보 기 &gt;</div>
                    {q.context.content}
                </div>
            )}

            <div className={`pr-opts cols-${oc}`}>
                {options.map((opt, i) => (
                    <div key={i} className="pr-opt">
                        <span className="pr-opt-no">{CIRCLED[i] ?? `(${i + 1})`}</span>
                        <span>{opt}</span>
                    </div>
                ))}
            </div>
        </div>
    );
};

/**
 * 측정된 블록 높이를 바탕으로 쪽에 채워 넣는다.
 * 바깥 배열의 각 묶음은 새 쪽에서 시작한다.
 *
 * 위에서부터 들어가는 만큼 채우고, 안 들어가는 블록만 다음 쪽으로 넘긴다.
 *
 * 쪽마다 목표 높이를 두고 균형을 맞춰 보기도 했으나,
 * 내용이 조금만 넘쳐도 두 쪽이 58% / 50% 처럼 어중간하게 갈려 오히려 지저분했다.
 * 남는 공간을 문항 사이에 나눠 넣는 방식도 간격이 들쭉날쭉해져 걷어냈다.
 */
function paginate(
    groups: Block[][],
    pageHeight: number,
    heights: Map<string, number>,
): { keys: string[]; group: number }[] {
    const pages: { keys: string[]; group: number }[] = [];

    groups.forEach((blocks, gi) => {
        let page: string[] = [];
        let used = 0;

        for (const b of blocks) {
            const h = heights.get(b.key) ?? 0;
            if (used > 0 && used + h > pageHeight) {
                pages.push({ keys: page, group: gi });
                page = [];
                used = 0;
            }
            page.push(b.key);
            used += h;
        }
        pages.push({ keys: page, group: gi });
    });
    return pages;
}

interface PrintViewProps {
    /** 정적 경로(/print/sample)에서는 URL 파라미터가 없으므로 직접 전달한다 */
    sessionIdProp?: string;
}

const PrintView: React.FC<PrintViewProps> = ({ sessionIdProp }) => {
    const { sessionId: paramSessionId } = useParams<{ sessionId: string }>();
    const sessionId = sessionIdProp ?? paramSessionId;
    const navigate = useNavigate();

    // ?mode=paper|answer|key — 링크로 특정 문서를 바로 열거나 일괄 인쇄할 때 쓴다
    const [searchParams] = useSearchParams();
    const initialMode = (['paper', 'answer', 'key'] as const)
        .find(m => m === searchParams.get('mode')) ?? 'paper';

    const [mode, setMode] = useState<PrintMode>(initialMode);
    const [session, setSession] = useState<LearningSession | null>(null);
    const [assets, setAssets] = useState<Asset[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState('');

    // 측정 결과
    const measureRef = useRef<HTMLDivElement>(null);
    const [heights, setHeights] = useState<Map<string, number> | null>(null);

    useEffect(() => {
        const load = async () => {
            if (!sessionId) {
                setError('차시 ID가 지정되지 않았습니다.');
                setIsLoading(false);
                return;
            }
            setIsLoading(true);
            setError('');

            if (sessionId === 'sample') {
                // 외부 도구(scripts/export-pdf.mjs)가 window.__PRINT_DATA__ 로 내용을 주입할 수 있다.
                // 파일을 고쳐 넣는 방식은 개발 서버 재컴파일과 겹쳐 화면이 비는 일이 있어 이렇게 바꿨다.
                const injected = (window as unknown as {
                    __PRINT_DATA__?: { session: LearningSession; assets: Asset[] };
                }).__PRINT_DATA__;
                setSession(injected?.session ?? SAMPLE_SESSION);
                setAssets(injected?.assets ?? SAMPLE_ASSETS);
                setIsLoading(false);
                return;
            }

            try {
                const found = await LearningSessionService.getSessionById(sessionId);
                if (!found) {
                    setError('차시를 찾을 수 없습니다.');
                    setIsLoading(false);
                    return;
                }
                setSession(found);
                const loaded = await Promise.all(found.assetIds.map(id => AssetService.getAssetById(id)));
                const valid = loaded.filter((a): a is Asset => a !== null);
                if (found.authoringVersion && valid.length !== found.assetIds.length) {
                    setError('원본에 연결된 지문이 누락되어 인쇄할 수 없습니다. 본부에서 원본을 확인해주세요.');
                    setAssets([]);
                    return;
                }
                if (valid.length === 0) setError('이 차시에 연결된 지문을 불러오지 못했습니다.');
                setAssets(valid);
            } catch (e) {
                console.error('[Print] 불러오기 실패:', e);
                setError('데이터를 불러오는 중 오류가 발생했습니다.');
            } finally {
                setIsLoading(false);
            }
        };
        load();
    }, [sessionId]);

    const sections = useMemo(() => {
        let counter = 0;
        return assets.map(asset => {
            const questions: NumberedQuestion[] = (asset.questions || []).map(q => ({ ...q, no: ++counter }));
            return { asset, questions };
        });
    }, [assets]);

    const allQuestions = useMemo(() => sections.flatMap(s => s.questions), [sections]);
    const timeLimit = session ? GRADE_TIME_LIMITS[session.gradeGroup] ?? 30 : 30;

    const docTitle =
        mode === 'paper' ? '문해력 평가지'
            : mode === 'answer' ? '답안지'
                : '정답 및 해설';

    const header = (withFields: boolean) => (
        <div className="pr-head">
            <div className="pr-head-top">
                <div>
                    <div className="pr-brand">가치인 문해력 평가</div>
                    <h1 className="pr-title">{session?.title}</h1>
                </div>
                <div className="pr-meta">
                    <div>{session?.gradeGroup}</div>
                    <div>객관식 {allQuestions.length}문항 · 제한시간 {timeLimit}분{session?.authoredPackage?.shortResponse ? ' · 선택 서술형 별도' : ''}</div>
                    {session?.authoringVersion && session.status !== 'APPROVED' && <div>검토용 초안 · 출제 승인 전</div>}
                    <div style={{ fontWeight: 800, color: '#111827' }}>{docTitle}</div>
                </div>
            </div>
            {withFields && (
                <div className="pr-fields">
                    <div className="pr-field"><span>이름</span><span className="pr-blank wide" /></div>
                    <div className="pr-field"><span>학교</span><span className="pr-blank wide" /></div>
                    <div className="pr-field"><span>날짜</span><span className="pr-blank" /></div>
                    <div className="pr-field" style={{ marginLeft: 'auto' }}><span>점수</span><span className="pr-blank narrow" /></div>
                </div>
            )}
        </div>
    );

    /**
     * 쪽 나눔의 단위가 되는 블록 목록.
     * 바깥 배열의 각 항목은 "새 쪽에서 시작하는 묶음"이다.
     */
    const groups: Block[][] = useMemo(() => {
        if (!session) return [];
        const short = session.authoredPackage?.shortResponse;
        const shortQuestion: Block[] = short ? [{ key: 'short-question', node: <div className="pr-q">
            <div className="pr-block-title">선택 서술형 · 객관식 결과와 별도 확인</div>
            <p>객관식을 마친 뒤 원하는 경우 작성합니다. 지문 {short.passageIndex}의 내용을 근거로 2~3문장으로 설명해주세요. 객관식 점수와 합산하지 않습니다.</p>
            <p style={{ marginTop: '3mm', fontWeight: 700 }}>{short.prompt}</p>
        </div> }] : [];

        if (mode === 'paper') {
            const perSection = sections.map((sec, idx) => {
                const first = sec.questions[0]?.no;
                const last = sec.questions[sec.questions.length - 1]?.no;
                const range = first === last ? `${first}` : `${first}~${last}`;
                const blocks: Block[] = [];

                if (idx === 0) {
                    blocks.push({ key: 'head', node: header(false) });
                    blocks.push({
                        key: 'notice',
                        node: (
                            <p className="pr-notice">
                                ※ 이 문제지에는 답을 적지 마세요. 답은 답안지에만 표시합니다.
                            </p>
                        ),
                    });
                }
                // 문항 범위 안내와 지문은 한 덩어리로 둔다.
                // 따로 두면 안내만 쪽 맨 아래에 남고 지문이 다음 쪽으로 넘어간다.
                blocks.push({
                    key: `${idx}-passage`,
                    node: (
                        <>
                            <div className="pr-section-label">
                                <span className="range">[{range}]</span>
                                다음 글을 읽고 물음에 답하시오.
                                <span className="pr-subject">· {sec.asset.subject}</span>
                            </div>
                            <div className="pr-passage">
                                <div className="pr-passage-body">{renderPrintPassage(sec.asset.content || '')}</div>
                            </div>
                        </>
                    ),
                });
                sec.questions.forEach(q => {
                    blocks.push({ key: `q-${q.no}`, node: <QuestionBlock q={q} />, isQuestion: true });
                });
                // 꼬리말은 블록에 넣지 않는다 — 흐름에 있으면 그것 하나 때문에
                // 쪽이 하나 더 생긴다. 쪽 아래 여백에 고정 배치한다.
                return blocks;
            });

            // 지문마다 새 쪽에서 시작하게 하면, 조금만 넘쳐도 뒤쪽이 텅 빈 채로 남는다.
            // (초등 저학년 1차시가 58% + 50% 두 쪽으로 쪼개지던 문제)
            // 문제집처럼 위에서부터 이어서 채우고, 지문 상자는 통째로만 넘어가게 둔다.
            return [perSection.flat(), ...(short ? [shortQuestion] : [])];
        }

        if (mode === 'answer') {
            const blocks: Block[] = [
                { key: 'head', node: header(true) },
                { key: 'title', node: <div className="pr-block-title">답안 표기란</div> },
                {
                    key: 'hint',
                    node: (
                        <p style={{ fontSize: '9.5pt', color: '#6b7280', marginBottom: '5mm' }}>
                            정답이라고 생각하는 번호에 표시하세요.
                        </p>
                    ),
                },
                ...allQuestions.map(q => ({
                    key: `omr-${q.no}`,
                    node: (
                        <div className="pr-omr-row">
                            <span className="pr-omr-no">{q.no}</span>
                            <span className="pr-omr-cat">{q.category}</span>
                            <span className="pr-omr-marks">
                                {CIRCLED.map((_, i) => (
                                    <span className="pr-omr-mark" key={i}>{i + 1}</span>
                                ))}
                            </span>
                        </div>
                    ),
                })),
            ];
            if (short) blocks.push(...shortQuestion, { key: 'short-answer-space', node: <div>
                <p>도움 여부: □ 도움 없음　□ 입력·기기 조작 도움　□ 내용 설명 도움</p>
                {[1, 2, 3, 4].map(line => <div key={line} style={{ borderBottom: '1px solid #9ca3af', height: '10mm' }} />)}
            </div> });
            return [blocks];
        }

        // 정답 및 해설
        const blocks: Block[] = [
            { key: 'head', node: header(false) },
            { key: 'kt', node: <div className="pr-block-title">정답표</div> },
            {
                key: 'table',
                node: (
                    <table className="pr-key-table">
                        <thead>
                            <tr>
                                <th style={{ width: '14%' }}>문항</th>
                                <th style={{ width: '20%' }}>정답</th>
                                <th>평가 역량</th>
                            </tr>
                        </thead>
                        <tbody>
                            {allQuestions.map(q => (
                                <tr key={q.no}>
                                    <td>{q.no}</td>
                                    <td className="pr-key-answer">{CIRCLED[q.answer - 1] ?? q.answer}</td>
                                    <td>{q.category}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                ),
            },
            { key: 'et', node: <div className="pr-block-title">해설</div> },
            ...allQuestions.map(q => ({
                key: `exp-${q.no}`,
                node: (
                    <div className="pr-exp">
                        <div className="pr-exp-head">
                            {q.no}. 정답 {CIRCLED[q.answer - 1] ?? q.answer}
                            <span className="pr-exp-tag">{q.category}</span>
                        </div>
                        <div className="pr-exp-body">{q.rationale || '해설이 등록되지 않은 문항입니다.'}</div>
                    </div>
                ),
            })),
        ];
        if (short) blocks.push(...shortQuestion,
            { key: 'short-understanding', node: <div className="pr-q"><b>확인할 내용</b><p>{short.expectedUnderstanding}</p><p>글의 이해·지문 근거·근거 연결·의미 전달을 교사가 확인합니다.</p></div> },
            { key: 'short-evidence', node: <div className="pr-q"><b>지문 근거 예시</b>{short.evidenceExamples.map((evidence, index) => <p key={index}>“{evidence}”</p>)}</div> },
            { key: 'short-full-example', node: <div className="pr-q"><b>확인 예시와 판정 이유</b><p>{short.fullExample}</p></div> },
            { key: 'short-partial-example', node: <div className="pr-q"><b>부분 확인 예시와 판정 이유</b><p>{short.partialExample}</p><p>다른 표현이나 다른 적절한 근거도 확인할 수 있습니다. 예시와 문장이 같아야 하는 것은 아닙니다.</p></div> });
        return [blocks];
    }, [mode, sections, session, allQuestions, timeLimit]);

    const flatBlocks = useMemo(() => groups.flat(), [groups]);

    // 숨긴 영역에서 실제 렌더 높이를 잰다. 단 폭이 바뀌면 다시 잰다.
    useLayoutEffect(() => {
        setHeights(null);
    }, [mode, assets.length]);

    useLayoutEffect(() => {
        if (heights !== null || flatBlocks.length === 0) return;
        const el = measureRef.current;
        if (!el) return;
        const map = new Map<string, number>();
        el.querySelectorAll<HTMLElement>('[data-block]').forEach(node => {
            const key = node.dataset.block!;
            map.set(key, node.getBoundingClientRect().height / 96 * 25.4); // px → mm
        });
        if (map.size > 0) setHeights(map);
    });

    const pages = useMemo(() => {
        if (!heights) return null;
        return paginate(groups, COL_HEIGHT_MM, heights);
    }, [heights, groups]);

    // 한 블록이 한 쪽보다 큰 경우 (지문이 지나치게 길 때) 알린다
    const oversized = useMemo(() => {
        if (!heights) return [];
        return flatBlocks
            .filter(b => (heights.get(b.key) ?? 0) > COL_HEIGHT_MM)
            .map(b => b.key);
    }, [heights, flatBlocks]);

    const nodeByKey = useMemo(() => {
        const m = new Map<string, React.ReactNode>();
        flatBlocks.forEach(b => m.set(b.key, b.node));
        return m;
    }, [flatBlocks]);

    if (isLoading) {
        return <div style={{ padding: 80, textAlign: 'center', color: '#6b7280' }}>인쇄용 문서를 준비하고 있습니다...</div>;
    }

    if (error || !session) {
        return (
            <div style={{ padding: 80, textAlign: 'center' }}>
                <p style={{ fontWeight: 700, marginBottom: 16 }}>{error || '차시 정보가 없습니다.'}</p>
                <button onClick={() => navigate(-1)} style={{ padding: '10px 20px', borderRadius: 10, border: '1px solid #d1d5db', cursor: 'pointer' }}>
                    돌아가기
                </button>
            </div>
        );
    }

    return (
        <div className="print-root">
            <div className="pr-toolbar no-print">
                <button className="pr-tab" onClick={() => navigate(-1)}>← 돌아가기</button>
                <button className={`pr-tab ${mode === 'paper' ? 'active' : ''}`} onClick={() => setMode('paper')}>문제지</button>
                <button className={`pr-tab ${mode === 'answer' ? 'active' : ''}`} onClick={() => setMode('answer')}>답안지</button>
                <button className={`pr-tab ${mode === 'key' ? 'active' : ''}`} onClick={() => setMode('key')}>정답·해설</button>
                <span className="pr-hint">
                    {pages ? `${pages.length}쪽` : '쪽 계산 중...'} · 인쇄 시 용지 A4 · 배율 100% · 여백 '기본'
                </span>
                <button className="pr-print-btn" onClick={() => window.print()}>인쇄 / PDF 저장</button>
            </div>

            {oversized.length > 0 && (
                <div className="pr-warn no-print">
                    ⚠️ 한 쪽에 담기지 않는 내용이 {oversized.length}개 있습니다. 해당 지문을 줄여주세요.
                </div>
            )}

            {/* 높이 측정용 (화면에 보이지 않음) */}
            {heights === null && (
                <div className="pr-measure" ref={measureRef} aria-hidden>
                    {flatBlocks.map(b => (
                        <div data-block={b.key} key={b.key}>{b.node}</div>
                    ))}
                </div>
            )}

            {/* 실제 쪽 — 블록은 위에서부터 자연스럽게 쌓는다.
                남는 공간을 문항 사이에 억지로 나눠 넣으면 간격이 들쭉날쭉해 오히려 지저분하다. */}
            {pages?.map((page, pi) => {
                return (
                    <div className="sheet" key={pi}>
                        {page.keys.map(k => (
                            <div className="pr-block" key={k}>
                                {nodeByKey.get(k)}
                            </div>
                        ))}
                        {/* 꼬리말은 본문 흐름 밖에서 쪽 맨 아래에 고정된다.
                            이어서 채우므로 한 쪽에 두 지문이 걸칠 수 있어 "지문 N / M" 표기는 없앴다. */}
                        <div className="pr-foot">
                            <span className="pr-foot-left">{session.title}</span>
                            <span className="pr-foot-page">{pi + 1} / {pages.length}</span>
                            <span className="pr-foot-right">{docTitle}</span>
                        </div>
                    </div>
                );
            })}
        </div>
    );
};

export default PrintView;

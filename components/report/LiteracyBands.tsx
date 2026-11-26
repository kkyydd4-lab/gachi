import React from 'react';
import { DomainResult, ErrorPatternItem, BandLevel } from '../../types/domain';
import { ERROR_CODES, DOMAIN_DESCRIPTION } from '../../data/errorCodes';

interface Props {
    domains?: DomainResult[];
    errorPattern?: ErrorPatternItem[];
    overallBand?: BandLevel;
    isProvisional?: boolean;
    isTeacherView?: boolean;
}

/** 검증 전 밴드는 숨기고, 정답 수와 풀이를 확인할 질문을 제공한다. */
const LiteracyBands: React.FC<Props> = ({
    domains, errorPattern, isProvisional, isTeacherView,
}) => {
    const hasBands = domains && domains.length > 0;
    const hasErrors = errorPattern && errorPattern.length > 0;
    if (!hasBands && !hasErrors) return null;

    // 과거 결과의 잠정 밴드도 능력 수준으로 제시하지 않는다.
    const mainPatterns = (errorPattern || []).filter(e => e.isMain);

    return (
        <div className="mt-12 pt-12 border-t border-gray-100 space-y-10">
            {/* ── 영역별 수준 ── */}
            {hasBands && (
                <div>
                    <h4 className="text-xl font-black text-navy mb-2 flex items-center gap-3">
                        <span className="material-symbols-outlined text-primary">stacked_bar_chart</span>
                        묶음 영역별 정답 수
                    </h4>
                    <p className="text-sm text-gray-400 mb-6">
                        학년 수준을 판단할 기준은 아직 검증되지 않았습니다. 이번 문항의 응답 결과를 보여드립니다.
                    </p>

                    <div className="space-y-5">
                        {domains!.map(d => {
                            return (
                                <div key={d.domain}>
                                    <div className="flex items-baseline justify-between mb-2">
                                        <div>
                                            <span className="font-black text-navy">{d.domain}</span>
                                            <span className="text-xs text-gray-400 ml-2">{DOMAIN_DESCRIPTION[d.domain as keyof typeof DOMAIN_DESCRIPTION]}</span>
                                        </div>
                                        <span className="px-3 py-1 rounded-lg text-xs font-black bg-gray-100 text-navy">
                                            {d.correct}/{d.total}문항 정답
                                        </span>
                                    </div>
                                </div>
                            );
                        })}
                    </div>

                </div>
            )}

            {/* ── 왜 틀렸는가 ── */}
            {hasErrors && (
                <div>
                    <h4 className="text-xl font-black text-navy mb-2 flex items-center gap-3">
                        <span className="material-symbols-outlined text-secondary">psychology_alt</span>
                        풀이 이유를 확인할 질문
                    </h4>
                    <p className="text-sm text-gray-400 mb-6">
                        고른 오답 선택지에 연결된 확인 항목입니다. 선택지만으로 틀린 원인이나 습관을 확정할 수 없습니다.
                    </p>

                    {mainPatterns.length > 0 && (
                        <div className="bg-gradient-to-r from-secondary/10 to-primary/10 rounded-2xl p-6 mb-6">
                            <p className="text-xs font-black text-secondary uppercase tracking-widest mb-3">먼저 확인할 항목</p>
                            {mainPatterns.map(e => (
                                <div key={e.code} className="mb-4 last:mb-0">
                                    <p className="font-black text-navy">
                                        {ERROR_CODES[e.code].label}
                                        <span className="text-gray-400 font-bold text-sm ml-2">{e.count}번</span>
                                    </p>
                                    <p className="text-sm text-gray-600 mt-1">{ERROR_CODES[e.code].parentText}</p>
                                    {isTeacherView && (
                                        <p className="text-xs text-primary mt-1.5">
                                            지도 →  {ERROR_CODES[e.code].teacherHint}
                                        </p>
                                    )}
                                </div>
                            ))}
                        </div>
                    )}

                    <div className="space-y-2">
                        {errorPattern!.map(e => (
                            <div key={e.code} className="flex items-center gap-3">
                                <span className="w-32 shrink-0 text-sm font-bold text-navy">{ERROR_CODES[e.code].label}</span>
                                <div className="flex-1 h-2 bg-gray-100 rounded-full overflow-hidden">
                                    <div
                                        className={`h-full rounded-full ${e.isMain ? 'bg-secondary' : 'bg-gray-300'}`}
                                        style={{ width: `${e.count / Math.max(...errorPattern!.map(item => item.count), 1) * 100}%` }}
                                    />
                                </div>
                                <span className="w-10 text-right text-sm font-bold text-gray-400">{e.count}</span>
                            </div>
                        ))}
                    </div>
                </div>
            )}

            {isProvisional && (
                <p className="text-xs text-gray-400 border-l-2 border-gray-200 pl-4 leading-relaxed">
                    이 평가는 문항과 해석 기준을 검토 중입니다. 실제 풀이와 교사 관찰을 함께 보고 학습 방향을 정해주세요.
                </p>
            )}
        </div>
    );
};

export default LiteracyBands;

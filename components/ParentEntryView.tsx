import React from 'react';
import { Link } from 'react-router-dom';

const steps = [
    ['01', '자녀와 함께 준비', '보호자가 계정을 준비하고, 자녀가 직접 글을 읽고 답합니다.'],
    ['02', '객관식 결과 확인', '문항별 응답과 정오, 이번 평가에서 확인한 점을 살펴봅니다.'],
    ['03', '선택 서술형과 상담', '제공되는 서술형은 선택입니다. 교사 확인 의견과 상담은 별도 절차로 진행합니다.'],
];

export default function ParentEntryView() {
    return <main className="min-h-screen bg-background-light text-navy">
        <header className="max-w-6xl mx-auto px-5 sm:px-8 py-6 flex items-center justify-between gap-4">
            <Link to="/" className="font-black text-xl tracking-tight">가치인 <span className="text-sm font-medium text-gray-500">읽기 평가</span></Link>
            <Link to="/login" className="text-sm font-bold shrink-0 underline underline-offset-4">기존 계정 로그인</Link>
        </header>
        <div className="max-w-6xl mx-auto px-5 sm:px-8 pt-8 sm:pt-16 pb-12">
            <section className="grid lg:grid-cols-[1.15fr_1fr] gap-8 lg:gap-14 items-start">
                <div>
                    <p className="text-primary font-bold text-sm mb-4">학부모와 자녀가 함께 살펴보는 읽기</p>
                    <h1 className="text-3xl sm:text-5xl font-black leading-tight tracking-tight break-keep">우리 아이는 글을<br />어떻게 이해하고 있을까요?</h1>
                    <p className="mt-6 text-gray-600 leading-relaxed break-keep max-w-xl">실제로 읽고 답한 내용을 바탕으로, 이해한 부분과 다시 살펴볼 부분을 함께 확인합니다. 결과를 보고 자녀와 나눌 질문도 준비해보세요.</p>
                    <div className="mt-8 flex flex-col sm:flex-row gap-3">
                        <Link to="/signup?next=diagnostic" className="rounded-2xl bg-navy text-white font-bold py-4 px-6 text-center">자녀 읽기 평가 준비하기</Link>
                        <Link to="/login?next=diagnostic" className="rounded-2xl border border-gray-300 bg-white font-bold py-4 px-6 text-center">계정이 있어요 · 평가 시작</Link>
                    </div>
                    <p className="mt-4 text-sm text-gray-500 leading-relaxed">결과 확인을 위한 계정이 필요합니다. 상담은 결과 확인 후 원하는 경우에만 신청합니다.</p>
                </div>
                <aside className="bg-white border border-gray-200 rounded-3xl p-6 sm:p-8 shadow-sm">
                    <h2 className="text-xl font-black mb-5">결과를 읽기 전에 알아주세요</h2>
                    <ul className="space-y-4 text-sm text-gray-600 leading-relaxed">
                        <li><b className="text-navy">이번 문항에서 관찰한 읽기입니다.</b> 한 번의 평가로 자녀의 전체 문해력이나 학교 성적을 확정하지 않습니다.</li>
                        <li><b className="text-navy">등수·백분위는 제공하지 않습니다.</b> 실제 응답과 문항별 결과를 중심으로 설명합니다.</li>
                        <li><b className="text-navy">교사 확인은 별도로 표시합니다.</b> 선택 서술형이 제공되면 원문을 보존하고, 확인된 의견만 교사 의견으로 보여줍니다.</li>
                        <li><b className="text-navy">문항과 제한 시간은 평가 화면에서 안내합니다.</b> 이용 가능한 평가가 없으면 새 응시를 시작하지 않습니다.</li>
                    </ul>
                </aside>
            </section>
            <section className="mt-14" aria-labelledby="entry-steps">
                <h2 id="entry-steps" className="text-xl sm:text-2xl font-black mb-6">이렇게 진행합니다</h2>
                <ol className="grid md:grid-cols-3 gap-4">
                    {steps.map(([number, title, description]) => <li key={number} className="bg-white rounded-2xl border border-gray-200 p-6">
                        <span className="text-primary font-black text-sm">{number}</span>
                        <h3 className="font-bold text-lg mt-3 mb-2">{title}</h3>
                        <p className="text-sm text-gray-600 leading-relaxed">{description}</p>
                    </li>)}
                </ol>
            </section>
            <section className="mt-8 rounded-2xl bg-navy/5 p-5 sm:p-6">
                <h2 className="font-bold mb-2">자녀가 직접 답할 수 있도록 도와주세요</h2>
                <p className="text-sm text-gray-600 leading-relaxed">조용한 곳에서 글을 읽게 해주세요. 기기 조작은 도와주셔도 되지만, 정답이나 글의 뜻을 대신 알려주면 자녀의 읽기를 살펴보기 어렵습니다. 선택 서술형에 도움을 주었다면 제출할 때 함께 표시해주세요.</p>
            </section>
            <footer className="mt-10 border-t border-gray-200 pt-6 flex flex-wrap gap-4 text-sm text-gray-500">
                <span>가치인 읽기 평가</span><Link to="/staff/login" className="underline">교사·본부 업무용 로그인</Link>
            </footer>
        </div>
    </main>;
}

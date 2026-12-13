# LUEN 국내 B2B Google SEO — 1차 실측/소스 진단 (2026-12-10)

## 목표와 범위
국내 기업 대표·마케팅 담당자·광고대행사가 일본 마케팅 파트너를 검색할 때 LUEN을 자연 검색에서 발견하고 유효 문의·계약까지 연결한다. 최우선 검색어는 일본 마케팅 대행사, 다음은 일본 인플루언서 마케팅 및 일본 유튜버 섭외. 1위는 도전 목표이지 보장 사항이 아니다. 이번 PR은 조사 자료만 추가하며 운영 HTML/CSS/JS, DNS, GA4, CRM, 문의 기능은 변경하지 않는다.

## 기준과 증거
- 운영 코드 비교 기준 main: 95b9fc6a674ae69b17da1896a9a9756c798ceb8d. 전체 트리 259 항목 확인, 핵심 HTML·robots·sitemap·운영 문서 직접 읽음. 전체 HTML의 전수 자동 검사는 미완료.
- 작업 브랜치 기준 luen-preview: b392965a14c419c3605467e42c11c55d0cd906a2. 이번 문서는 main 기준 진단이며 preview 전체 diff 검증은 다음 단계.
- 홈페이지 저장소 LUEN은 정적 HTML/CSS/JS, CRM content-intelligence-hub는 별도 저장소. Vercel luen-homepage와 content-intelligence-hub 프로젝트 확인.
- 기존 운영 문서 docs/LUEN_PRODUCTION_ORIGIN_DNS_20261029.md에 따르면 당시 공식 도메인은 GitHub Pages, 카페24는 DNS 관리, Vercel은 별도 배포. 2026-12-10 현재 DNS 실측은 웹 조회 실패로 미확인. 호스팅 전환 보류.
- 공개 본문 확인: https://luenkorea.com/ , https://luenkorea.com/services/japan-marketing/ , https://luenkorea.com/services/japan-creator-marketing/ , https://luenkorea.com/services/youtube-creator-marketing/ . 웹 검색 도구 결과는 국내 Google 순위 실측이 아니다.

## 발견 사항 및 우선순위
| 우선 | 증거 | 판정 및 작업 |
|---|---|---|
| P0 | 메인 title은 한국·일본 크리에이터 마케팅·유튜브 마케팅 대행사, H1은 브랜드 슬로건, 핵심 일본 서비스 2개로 직접 연결하는 a 링크가 소스에 없음(services 허브 경유) | 기존 슬로건/디자인 유지. 의미 있는 설명문과 두 서비스로 직접 연결되는 문맥 링크 설계. 홈은 브랜드/서비스 허브 역할 유지. |
| P0 | /services/japan-marketing/ title은 일본 마케팅 대행사 포함. H1은 전략적 슬로건. 6단계 운영과 사례, FAQ, 비용/비교 가이드 링크 존재 | 새 URL 불필요. 기존 강점 보존하면서 첫 화면에서 고객/서비스 명확화, 두 목표(일본 시장 판매 vs 방한 방문) 분기, 산출물/책임 범위/예산 판단/사례 증거 링크 보강. |
| P0 | /services/japan-creator-marketing/ title은 일본 크리에이터 마케팅, H1도 크리에이터 매칭 중심. 3개 성과 지표·매칭 기준·운영 흐름·비용 링크 존재 | 인플루언서 마케팅/섭외 검색 의도 명확화. 제품형/방문형/유료 콘텐츠 차이, 후보 선정표 예시, 실제 진행 범위, 인사이트 수집 기준 추가. |
| P0 | /services/youtube-creator-marketing/ title은 일반 유튜브 롱폼, 본문은 일본 크리에이터 8인 패키지 등 포함 | 일본 유튜버 섭외 의도에 맞는 문구 및 PPL/브랜디드 비교 고도화. 실제 제공 가능한 패키지, 범위, 검증된 영상 사용. |
| P1 | 비용 및 대행사 비교 인사이트 기존 2개, 각각 title/canonical/Article JSON-LD 있음 | 경쟁 콘텐츠 재작성 대신 익명화 견적·업무 체크리스트·증빙 기반으로 고도화. 가격·표본 미검증 수치는 공개 금지. |
| P1 | 사례 수치: 메인 bibigo 292만+, creator service MASUBUCHI × F&B 2M+. 동일 캠페인/기간 여부 미확인. YUKI 예약 1,000+는 클리닉 측 확인 표기 | 서로 다른 수치가 오류라고 단정하지 말고 기간·범위·원본 증빙을 확인. 사례별 데이터 사전 구축. |
| P1 | /cases/masubuchi-bibigo/는 meta refresh 0으로 /creators/masubuchi-sachiyo/ 이동, canonical도 프로필. sitemap 미등록 | 의도된 리디렉션, 누락 오류 아님. 기존 고객 동선 및 canonical 유지. 사례 독립 URL은 검색 의도와 기존 요청을 검토한 후 별도 결정. 실제 상세 case HTML 3개 + 프로필 연결 사례 1개. |
| P1 | sitemap.xml 22개 URL, robots.txt Allow / 및 sitemap 선언. 핵심 페이지 5개 canonical/index robots/JSON-LD 확인 | 저장소 파일 존재와 실제 HTTP/색인 상태 분리. 운영 robots/sitemap HTTP 조회 도구 실패. DNS/HTTP/색인 검증 전 정상 확정 금지. |
| P1 | 홈·핵심 서비스 GA4 스크립트 존재 | GA4 수집 및 문의 이벤트 정상 여부는 미확인. 실제 측정 기준 확보. |
| P2 | 기존 사이트에 다수 QA 스크립트와 디자인 규칙 | 신규 프레임워크/디자인 재구축 금지. 홈페이지 아이보리·베이지/오렌지 CTA, 실제 이미지, 모션, 포털 링크 유지. |

## 경쟁 페이지 표본 (자사 주장과 실제 검증 결과를 구별)
| 업체 | 공개 페이지 | 확인된 강점 | LUEN 추가 가치 검증 기준 |
|---|---|---|---|
| 코리너스 | https://www.koreaners.co/japan-influencer-marketing | 한국/일본 대행사 비교, 가격 범위 공개, 비교 기준일 | 같은 범위의 견적 비교표, 저작권/세금/환율/운영비 분리, LUEN 실제 협업 사례 연결 |
| 뜻밖의 마케팅 | https://unexpected.co.kr/kudasai | 복수 상품 가격, 운영 프로세스, 크리에이터 지표 샘플 | 공개 가능한 실제 캠페인 구성, 성과/기간/근거, 단계별 산출물, 부적합 상황까지 안내 |
| WISEK | https://www.wisek.kr/japan-influencer-marketing | 화장품 시딩, 메가와리, 후보 승인·발행·리포트 흐름 | 일본 판매와 방한 방문의 별도 전략/측정, 실제 영상 및 선정 이유, 업종별 적용 사례 |
| 와이어디 | https://blog.wiredy.io/japan-marketing-agency-comparison | 여러 대행사 및 선택 기준 정보 | 중립적인 발주 체크리스트, RFP 예시, 동일 조건 견적 비교 |
| LINKON | https://pre.linkonkr.com/ko | 일본 전문 서비스와 인플루언서/병원 포지셔닝 | 실제 LUEN 역할, 근거 있는 캠페인 성과, 직접 문의 동선 |
경쟁사 수치는 자체 공개 주장으로 독립 검증되지 않았다. 현재 순위·백링크·모바일 성능·디자인 정밀 비교는 미완료. 공개 본문 표본 비교는 검색 결과 상위 10개 실측을 대체하지 않는다.

## 키워드 및 URL 매핑
별도 CSV kr-keyword-candidates-20261210.csv: 15개 클러스터 × 10개 = 중복 없는 150개 후보. P0 30개는 조사 우선 그룹이지 검색량 순위가 아니다. 모든 월간 검색량/CPC/자연검색 순위/경쟁도 미측정. 대표 3개 페이지 + 비용 및 비교 인사이트 2개를 우선 검증한다. 동일 검색 의도는 동일 URL로 통합, 홈페이지 및 서비스 페이지 중복 최적화 방지. 시딩/뷰티/클리닉/F&B/커머스 신규 페이지는 수요·실제 업무 범위 확인 후 결정.

## 첫 번째 페이지 편집 브리프 — /services/japan-marketing/
1. 기존 H1 디자인 및 메시지 유지 여부를 실제 브라우저에서 비교. 첫 화면에 한국 브랜드를 위한 일본 마케팅 대행 서비스라는 설명을 자연스럽게 명시.
2. 고객 목표별 분기: 일본 소비자 구매/인지 vs 방한 일본인 매장 방문/예약. 각각 대상, 적합 채널, 측정 지표, 맞지 않는 상황.
3. 업무 범위 및 발주 산출물 표: 목표 정의, 후보 추천 사유, 조건/일정 조율, 콘텐츠 방향·가이드, 발행 검수, 성과 확인. 계약에 없는 업무나 판매 보장은 금지.
4. 예산 결정 구조: 크리에이터 보수, 운영 범위, 제작 조건, 2차 사용, 제품/출장 등 별도 비용. 공개 단가와 실제 LUEN 확정 견적 구분. 관련 비용 가이드 링크.
5. 실제 사례: 승인된 원본 영상/사진, LUEN 역할, 집계 기간·지표·출처, 결과 해석과 한계. 기존 프로필 연결은 유지.
6. 대행사 선정 질문 및 문의 전 필요한 최소 정보. 관련 서비스/가이드 연결. 기존 문의 경로 유지.
7. 작성 후 경쟁 페이지 3개와 동일 기준 비교: 질문 충족, 업무 의사결정 지원, 독창적 증빙, 디자인 및 모바일 가독성, 내부 링크, 전환 흐름. 작성자 자기 점수만으로 승인 금지.

## 다음 단계 및 검수
- GSC 도메인 속성: 최근 90일 및 가능한 경우 16개월, KR, 웹, query/page/device별 클릭·노출·CTR·평균순위 및 색인/사이트맵/CWV. Google Ads Keyword Planner: 한국·한국어·Google 검색량/CPC. 광고 경쟁과 SEO 경쟁 분리. GA4 organic landing/session 및 문의 이벤트. 접근 권한 확보 필요.
- 우선 30개 키워드 각각 한국/한국어 환경에서 데스크톱·모바일 자연검색 결과 10개 기록(광고 제외). 수집 날짜, 위치, 기기, URL, 페이지 유형 기록. GSC 평균순위와 단일 SERP 관측 분리.
- 현재 코드 전체 URL/메타/내부링크 자동화 검사, 운영 DNS/HTTP/redirect/robots/sitemap 확인. 기존 scripts/qa-production-origin.mjs 및 scripts/check-site.mjs 활용.
- 기존 LUEN 개발 지침 docs/LUEN_DEVELOPMENT_WORKFLOW.md 준수: 별도 PR → 코드 QA → Preview 실제 화면 QA → 통합 → 대표 승인 후 운영 배포. PC/모바일 Lighthouse 반복 비교, 필수 기능 회귀 검사. 문서 PR은 화면을 수정하지 않는다.
- 승인 조건: 근거 없는 주장 0, 핵심 검색 질문 해결 및 실제 산출물 명시, 검증된 사례, 디자인 기준 유지, 색인 치명 오류 0, 문의·포털 정상, 외부 검토 기록. 순위 보장 금지. 성능 점수는 사용자 경험 지표이지 순위 보장 아님.
- Google 공식 기준: https://developers.google.com/search/docs/fundamentals/creating-helpful-content , https://developers.google.com/search/docs/fundamentals/seo-starter-guide , https://developers.google.com/search/docs/appearance/page-experience .

## 상태
1차 소스/공개 본문 진단 및 후보 생성 완료. 전체 기술 QA, 실측 검색 데이터, 순위 경쟁 분석, 시각 비교, 콘텐츠 구현, 운영 반영 미완료. 이 PR에 제품 코드는 없음.


## 2026-12-13 업데이트 — 현재 운영 사이트 기준 우선 적용
이전 본문은 12월 10일 조사 기록이며 현재 구현 지시가 아니다. 최신 main 1ef256c13b47592d024aa5f47a56f07fcd7db44e 기준으로 다음 내용을 우선한다.
- 운영 기술 QA: 21개 canonical 페이지 모두 실제 HTTP 200 및 SHA-256 일치, 오류/경고 0. 구형 URL 4개 canonical/즉시 이동/목적지 검증 통과 (#219, run 49064173866). 
- 기존 일본 마케팅·크리에이터 마케팅의 독립 페이지는 /services/로 통합되었고, 일본 인바운드는 /insights/japan-inbound-creator-marketing/으로 통합되었다. 이전 편집 브리프를 적용해 삭제된 페이지를 재생성하지 않는다.
- CSV 150개 키워드/15개 클러스터 원문 및 가설 우선순위 유지. 변경된 대상 URL 40개 행. 일본 시장 진출 전략 클러스터는 기존 일본 시장 진출 준비 가이드에 우선 연결. 시딩·뷰티·클리닉·F&B·큐텐 등 미검증 수요는 신규 페이지 자동 생성 금지. 검색량, CPC, 경쟁도, 순위 실측 컬럼은 그대로 미측정. 첫 당사자 검색 데이터는 별도 권한 있는 Search Console에서 확인하며 공개 저장소에 상세 수치를 복사하지 않는다.
- 상업 페이지 3개(서비스 허브, 유튜브, 인스타그램)는 기술 오류가 없으나 Google 색인 미완료. 기존 홈과 비용/대행사 비교/유튜버 매칭/시장 진출 가이드의 설명형 내부 링크는 이미 존재한다. 색인 요청 한도 초과로 요청·추가 URL 검사·사이트맵 재제출 보류. 새 URL 생성으로 우회하지 않는다.
- 우선순위: 기존 검색 유입 가이드 유지 → 서비스 3개 색인 추후 확인 → 실제 검색 성과와 문의 유입 기반으로 제목/본문 개선 필요성 판단. 실제 성과나 검색 순위 보장 금지. 새로운 유료 도구 결제 없음.
- 현재 PR은 조사표와 문서만 변경한다. 운영 배포/병합은 하지 않는다.

# fromlilo

fromlilo 사이트와 업무 자동화 툴을 함께 관리하는 단일 최신 저장소입니다.

## 기준 저장소

- 로컬 경로: `/Users/lilo/fromlilo`
- GitHub 원격: `https://github.com/Liloshare/fromlilo.git`
- 운영 배포: Cloudflare Pages `fromlilo`
- 운영 URL: `https://fromlilo.com`

예전 `/Users/lilo/fromlilo.com` 저장소의 랜딩/서비스 문서는 이 저장소에 합쳐져 있습니다. 앞으로는 이 저장소만 수정합니다.

## 주요 경로

- `index.html`, `styles.css`: 메인 랜딩 페이지 (Vision QC · 돈세잼 · Drop Shop 소개)
- `shop.html`: Drop Shop 준비 중 안내 페이지
- `tools/`: Annotation Tools 허브
- `tools/visionqc/`: Vision QC 툴
- `donsejam/`, `public/donsejam/`: 돈세잼 가계부 (소스는 `~/Projects/donsejam/static`, `tools/sync_to_fromlilo.sh`로 동기화)
- `docs/visionqc-annotation-coverage.md`: Vision QC annotation 표시/UNMATCH 재발 방지 기록
- `ai-services/`: AI 서비스 기획 문서
- `automation-tools/`: 자동화 툴 기획 문서
- `shop/`: 쇼핑몰 기획 문서

## 실행

로컬 개발 서버:

```bash
npm run dev
```

운영 반영:

```bash
git push origin main
```

Cloudflare Pages `fromlilo` 프로젝트가 `main` 브랜치 push를 감지해 자동으로 `npm run build`를 실행하고 `dist/`를 배포합니다.

수동 재배포가 필요할 때:

```bash
npm run deploy
```

`npm run deploy`는 자동 배포가 지연되거나 Cloudflare 캐시 확인이 필요할 때만 쓰는 백업 경로입니다.

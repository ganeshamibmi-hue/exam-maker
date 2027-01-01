# 과외 준비실 (문제집으로 프린트 만들기)

문제집 PDF에서 문제를 골라 프린트를 만들고, 학생별로 채점·오답·약한 유형·진도를 관리하는 웹 프로그램입니다.

**사이트 주소:** https://ganeshamibmi-hue.github.io/exam-maker/

## 할 수 있는 일

- 문제 번호 자동 인식 (색칠된 번호 상자, 4자리 번호, 「대표문제」·「예제」 표시 포함)
- 한 페이지 1~6문제, 1단/2단 배치, 번호 새로 매기기
- 원하는 파일 이름으로 PDF 저장
- 문제 유형 파악: 문제 위의 「유형 09 ○○」 제목을 읽어 문제마다 유형을 붙임 (글자 정보가 없는 PDF도 그림에서 읽음)
- 학생 관리: 학생 추가·삭제, 메모, 숙제·진도 기록
- 프린트 기록·채점: 만든 프린트를 학생 기록에 저장하고, 틀린 문제를 눌러 채점
- 오답 → 오오답 → 오오오답 프린트를 이어서 만들기, 오오답부터 또 틀린 문제는 약점으로
- 약한 유형 정리: 유형별 정답률과 약점 문제, 그 유형만 모아 프린트
- 학생 정보 백업 내보내기·불러오기

## 개인 정보

- 문제집 PDF와 학생 정보는 **사용하는 사람의 브라우저 안에서만** 처리·저장됩니다. 어떤 서버로도 보내지 않습니다.
- 그래서 사이트 주소를 다른 사람과 공유해도, 그 사람에게는 내 학생 정보가 보이지 않습니다.
- 브라우저 기록(사이트 데이터)을 지우면 학생 정보도 지워지니, 가끔 「학생 관리 → 백업 내보내기」로 저장해 두세요.

## 함께 쓰는 공개 프로그램

- [pdf.js](https://github.com/mozilla/pdf.js) (Apache-2.0), [pdf-lib](https://github.com/Hopding/pdf-lib) (MIT)
- [Tesseract.js](https://github.com/naptha/tesseract.js) 7.0.0, tesseract.js-core 7.0.0 (Apache-2.0), 한글 학습 자료 `kor.traineddata` (tessdata best_int, Apache-2.0) — `ocr/` 폴더. 유형 이름을 읽을 때 처음 한 번 불러오며, 이 기기 안에서만 처리합니다.

## 사이트 켜기 (처음 한 번)

저장소의 **Settings → Pages** 에서
**Source: Deploy from a branch**, **Branch: `main` / `/ (root)`** 를 고르고 **Save** 를 누르면,
1~2분 뒤 위 주소로 열립니다.

## 고치는 법 (개발용)

`index.html`은 `src/` 파일과 라이브러리(pdf.js 3.11.174, pdf-lib 1.17.1)를 하나로 묶은 파일입니다.

```bash
mkdir libs && cd libs && npm pack pdfjs-dist@3.11.174 pdf-lib@1.17.1
for f in *.tgz; do mkdir -p "${f%.tgz}" && tar xzf "$f" -C "${f%.tgz}"; done; cd ..
python3 src/build.py libs        # → exam-maker.html 생성 (index.html로 복사)
```

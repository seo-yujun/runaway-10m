# 외부 자료 출처와 라이선스

이 작품에 들어간 외부 파일은 아래가 전부다. 새로 받으면 여기에 한 줄씩 더한다.

| 파일(위치) | 무엇 | 출처 | 만든 사람 | 라이선스 | 받은 날 |
|---|---|---|---|---|---|
| `public/vendor/hdri/kloofendal_48d_partly_cloudy_puresky_1k.hdr` (1.4MB) | 한낮 하늘 HDRI(배경·반사 조명) | [Poly Haven](https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky) | Greg Zaal(원본), Jarod Guest(하늘 편집) | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | 2026-12-13 |
| `public/vendor/models/kenney-factory/*.glb` + `Textures/colormap.png` (26개, 약 0.7MB) | Factory Kit 3.0 중 일부(화면·레버·상자·경고등·기계 등) | [Kenney Factory Kit](https://kenney.nl/assets/factory-kit) (`kenney_factory-kit_3.0.zip`, 4.5MB 중 일부만 복사) | Kenney (www.kenney.nl) | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) — 원문은 `kenney-factory/License.txt` | 2026-12-13 |
| `public/vendor/models/quaternius/Worker.gltf`(2.9MB), `Casual_2.gltf`(3.0MB), `Farmer.gltf`(2.9MB) | 작업자 캐릭터 3개(뼈대·애니메이션 포함, 텍스처 없음, 각 약 5천 삼각형) | [Quaternius Ultimate Modular Men Pack](https://quaternius.com/packs/ultimatemodularcharacters.html) (Google Drive: Individual Characters / glTF) | Quaternius | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) — 팩 페이지 표기(License.txt는 받지 않음) | 2026-12-13 |
| `public/vendor/three.module.js`, `controls/`, `loaders/`, `utils/` | three.js 0.160.0 | [three.js](https://github.com/mrdoob/three.js) (npm `three@0.160.0`) | three.js authors | MIT — `public/vendor/three-LICENSE.txt` | brake-1s 작품의 같은 버전에서 복사 |
| `public/vendor/qrcode.js` | QR 코드 생성(5단계용) | npm `qrcode-generator@1.4.4` | Kazuhiko Arase | MIT — 파일 머리말 | brake-1s 작품의 같은 버전에서 복사 |

## 사용 주의
- Quaternius 모델에는 Death·HitRecieve·Punch·Gun 같은 애니메이션도 들어 있지만, 이 작품에서는 **Idle·Walk·Run(대기·걷기·뛰기)만 쓴다**(다치는 장면을 그리지 않는다는 규칙).
- 작업자 5명에 쓴다(`public/js/workers.js`). 파일을 못 불러오면 코드로 만든 단순한 사람 모양으로 바뀐다.

## 직접 만든 것(외부 파일 아님)
- 공장 건물·철골·반응기·배관·제어실·이웃 건물·울타리·작업자 모양: `public/js/plant.js`, `public/js/workers.js`의 코드로 생성. 배치는 CSB 보고서 설명을 참고한 **가상 재구성**.

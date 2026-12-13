# WORLD-RENDER-01 에셋 출처

2026년 12월 7일에 기준 커밋 `e55979cbd964f984ea88351c64fc2b56ee274be0`의 제작 경로와 후보 에셋의 원 발행 페이지를 확인했다. 이번 변경에 편입한 새 외부 모델·텍스처 파일은 0개다. 사용한 공연장 지오메트리는 저장소의 ART-03 에셋과 프로젝트에서 모델링한 파일로 구성된다. 기존 B-03의 MakeHuman 원본은 기존 라이선스 기록을 따른다. [기존 에셋 라이선스](../../public/world/LICENSES.txt)

## 제작 및 검증

- 라운지 가구 50개 배치의 소파, 테이블, 램프, 화분, 스툴과 바 소품을 기존 오브젝트 위치에 맞춰 제작했다. 가죽과 석재는 저장소의 WB1 절차적 PBR 맵을 재사용했다. 반복 소파·테이블·램프·스툴은 종류별로 메시를 공유한다. 병과 잔은 선반과 카운터별로 묶었다. 선반 잔은 반사를 살린 불투명 재질이며 서쪽 파일럿 잔은 알파 블렌딩을 사용한다. [라운지·바 제작](interior.py) · [WB1 PBR 제작](../world-blender-01/build_lounge.py)
- DJ 데크, 랙, 트러스와 조명 주변의 하드웨어 디테일은 기존 장비 위치에 맞춰 직접 제작했다. 기존 장면을 읽어 선택한 지오메트리를 GLB에 합치고, 정적 확산광은 Cycles에서 UV1 아틀라스로 계산한다. [무대 디테일](stage_detail.py) · [GLB와 UV1 빌드](build_venue.py)
- DJ 조작부의 미세 가공 자국은 Cycles Selected-to-Active로 102,400개 쿼드의 고밀도 표면에서 저밀도 UV 평면으로 옮겼다. 256×256 탠전트 노멀 PNG를 다시 읽어 총 65,536텍셀의 커버리지와 44,055개 텍셀의 평면 법선 대비 변화를 확인했다. 파일은 19,291바이트이며 RGB의 +X/+Y/+Z 값을 Non-Color 데이터로 사용한다. 결과 PNG와 검사 JSON은 `.data/world-render-01/normal/`에 있다. [노멀맵 제작 및 검사](bake_control_normal.py)
- Blender 5.3에서 좌석 31개의 좌판 높이와 스툴 4개의 발받침 높이를 실제 메시에서 검증했다. 변경한 50개 배치의 삼각형 수는 67,994 → 59,522개였다. 선반의 병·잔 묶음은 21,820 → 11,004개, 스툴 한 개는 624 → 560개다. 수치는 변경 대상의 지오메트리 합계이며 브라우저 프레임 측정과 별도로 기록한다. 원자료는 `.data/world-render-01/interior-check/interior-audit.json` 및 `interior-pilot-audit.json`에 있다.

저장소 루트에서 노멀 타일을 다시 생성하고 이미지를 검증한다.

```powershell
& 'C:/Program Files/Blender Foundation/Blender 5.3/blender.exe' -b -t 2 --factory-startup --python-exit-code 11 --python docs/world-render-01/bake_control_normal.py --
```

## 외부 후보 조사

아래 발행 페이지에서 에셋의 CC0 1.0 표기를 확인했다. CC0는 발행자가 보유한 저작권 및 관련 권리 범위에서 상업적 이용, 수정과 재배포를 허용한다. Poly Haven은 에셋의 CC0 적용 범위와 별도로 사이트 자체 콘텐츠의 권리를 안내한다. Mint와 Free Game 3D Assets는 아래 해당 후보의 AI 생성 출처를 공개하고 있다. [CC0 안내](https://creativecommons.org/publicdomain/zero/1.0/) · [Poly Haven 라이선스](https://polyhaven.com/license) · [Mint 제작 설명](https://mint.gg/free-3d-models/dj-controller) · [Free Game 3D Assets 제작 설명](https://3d.freegameui.net/en)

| 용도 | 배치와 렌더링 관점에서 확인한 점 | 원 발행 페이지 |
| --- | --- | --- |
| 소파·가죽 | Sofa 02는 폭 1.8m라서 기존 좌판 간격 및 팔걸이와 맞춤이 필요하다. 가죽 질감만 비교할 수 있는 PBR 후보도 있다. | [Poly Haven Sofa 02](https://polyhaven.com/a/sofa_02) · [Fabric Leather 02](https://polyhaven.com/a/fabric_leather_02) |
| 테이블·석재·벽 | 원형 테이블의 비율과 적당한 표면 변화의 비교 자료다. 석재와 콘크리트는 색상·노멀·러프니스만 필요한 해상도로 사용할 수 있다. | [Poly Haven Coffee Table Round 01](https://polyhaven.com/a/coffee_table_round_01) · [Marble Rock 03](https://polyhaven.com/a/marble_rock_03) · [Brushed Concrete 2](https://polyhaven.com/a/brushed_concrete_2) |
| 스툴 | 원형 좌판과 발받침 링은 현행 B-03 착석과 신발 위치에 맞춘 재설계가 필요하다. | [Poly Haven Bar Chair Round 01](https://polyhaven.com/a/bar_chair_round_01) |
| 램프 | 금속 구조 참고용이다. 외부 모델은 폭 1.2m의 천장형이고 현행 테이블 램프는 소형 돔이다. | [Poly Haven Caged Hanging Light](https://polyhaven.com/a/caged_hanging_light) |
| 잎·화분 | 0.8m, 약 70,000개 삼각형의 원본이다. 작은 테이블 위에는 간결한 잎과 단일 화분 메시가 맞는다. | [Poly Haven Potted Plant 02](https://polyhaven.com/a/potted_plant_02) |
| 병·잔 | 병 원본 네 개는 약 29,000개 삼각형이다. Mint의 잔 한 개도 약 20,000개라 반복 진열에는 레이블·투명 그룹과 메시 축소가 필요하다. | [Poly Haven Wine Bottles 01](https://polyhaven.com/a/wine_bottles_01) · [Mint Clear Drinking Glass](https://mint.gg/free-3d-models/clear-drinking-glass) |
| DJ 장비 | Innerscene 원본 Twin Deck은 약 16,000개 삼각형이다. Mint 컨트롤러는 19,996개이고 GLB는 1.6MB다. 페이더·조그휠의 형상 참고에 적합하다. | [Innerscene Twin Deck](https://www.innerscene.com/tools/library/3d-parts/twin-deck-dj-controller-22e8c971) · [Mint DJ Controller](https://mint.gg/free-3d-models/dj-controller) |
| 스피커 | 공연장용 라인 어레이와 서브우퍼 묶음이다. 발행된 GLB 전체가 29.9MB이고 텍스처가 22개다. 기존 클럽 크기에는 필요한 장비 부품만 검토할 수 있다. | [Free Game 3D Assets Live Line Array Speaker Kit](https://3d.freegameui.net/en/models/live-line-array-speaker-kit) |
| 무빙헤드·트러스 | 무빙헤드 하우징이나 트러스 클램프를 검토할 수 있다. 렌더러가 사용하는 회전축, 렌즈 원점, 공연 제어 ID는 별도의 맞춤이 필요하다. | [Free Game 3D Assets Live Lighting Fixtures Kit](https://3d.freegameui.net/en/models/live-lighting-fixtures-kit) · [Live Truss Lighting Kit](https://3d.freegameui.net/en/models/live-truss-lighting-kit) |

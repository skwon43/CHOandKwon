"""Draw the dimensioned plan and section from the blockout's spatial contract."""

import json
from html import escape
from pathlib import Path


ROOT = Path(__file__).resolve().parent
PLAN = json.loads((ROOT / "club_plan.json").read_text(encoding="utf-8"))
PAPER = "#f5f6f3"
INK = "#14252a"
MUTED = "#465d63"
GRID = "#c6cec9"
TEAL = "#087276"
AMBER = "#985320"
VIOLET = "#624c8a"
ZONE_COLORS = {
    "Lobby": "#e4e9e6", "Entry": "#d4e1df", "Dance": "#cde5e2",
    "Stage": "#d8cdea", "Backstage": "#dfe0e5", "Bar": "#efd9bf",
    "FrontLounge": "#e9d6c4", "LoungeWest": "#ebddc9", "LoungeEast": "#ebddc9",
}


class Sheet:
    def __init__(self, width, height, title, subtitle):
        self.width = width
        self.height = height
        self.items = []
        self.rect(0, 0, width, height, PAPER)
        self.text(56, 47, "FIRST STAGE  /  WORLD-01-B", 16, TEAL, weight=700)
        self.text(56, 96, title, 38, INK, weight=700)
        self.text(57, 127, subtitle, 16, MUTED)
        self.line(56, 151, width - 56, 151, GRID)

    def text(self, x, y, value, size=15, color=INK, anchor="start", weight=400, transform=""):
        self.items.append(f'<text x="{x}" y="{y}" fill="{color}" font-size="{size}" '
                          f'text-anchor="{anchor}" font-weight="{weight}" {transform}>{escape(value)}</text>')

    def rect(self, x, y, width, height, fill, stroke="none", sw=1, rx=0):
        self.items.append(f'<rect x="{x}" y="{y}" width="{width}" height="{height}" '
                          f'fill="{fill}" stroke="{stroke}" stroke-width="{sw}" rx="{rx}"/>')

    def line(self, x1, y1, x2, y2, color=INK, sw=1, dash="", arrow=False):
        self.path([(x1, y1), (x2, y2)], color, sw, dash, arrow)

    def path(self, points, color, sw=1, dash="", arrow=False, fill="none"):
        coords = ' '.join(f'{x:.2f},{y:.2f}' for x, y in points)
        marker = 'marker-end="url(#arrow)"' if arrow else ''
        self.items.append(f'<polyline points="{coords}" stroke="{color}" stroke-width="{sw}" '
                          f'fill="{fill}" stroke-dasharray="{dash}" {marker} stroke-linejoin="round"/>')

    def dot(self, x, y, radius=4, color=TEAL):
        self.items.append(f'<circle cx="{x}" cy="{y}" r="{radius}" fill="{color}"/>')

    def hdim(self, x1, x2, y, label):
        self.line(x1, y, x2, y, MUTED)
        for x in (x1, x2):
            self.line(x - 4, y + 4, x + 4, y - 4, MUTED, 1.5)
        self.text((x1 + x2) / 2, y - 7, label, 14, INK, "middle", 700)

    def vdim(self, x, y1, y2, label):
        self.line(x, y1, x, y2, MUTED)
        for y in (y1, y2):
            self.line(x - 4, y + 4, x + 4, y - 4, MUTED, 1.5)
        cy = (y1 + y2) / 2
        self.text(x - 8, cy, label, 14, INK, "middle", 700, f'transform="rotate(-90 {x-8} {cy})"')

    def notes(self, x, y, title, body):
        self.text(x, y, title, 18, INK, weight=700)
        for i, line in enumerate(body, 1):
            self.text(x, y + 23 * i + 5, line, 14, MUTED)

    def save(self, filename):
        start = f'''<svg xmlns="http://www.w3.org/2000/svg" width="{self.width}" height="{self.height}" viewBox="0 0 {self.width} {self.height}" font-family="Malgun Gothic, Arial, sans-serif">
<defs><marker id="arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto" markerUnits="strokeWidth"><path d="M0 0L8 4L0 8Z" fill="{TEAL}"/></marker></defs>'''
        (ROOT / filename).write_text(start + "\n" + "\n".join(self.items) + "\n</svg>\n", encoding="utf-8")


def floor_plan():
    sheet = Sheet(1330, 1200, "지하 클럽 평면도", "블록아웃 검수  ·  단위 m  ·  실내 24.00 × 32.00  ·  무대 방향 +Y")
    scale = 27

    def point(x, y):
        return 458 + x * scale, 652 - y * scale

    def region(bounds, fill, stroke="none", sw=1):
        x0, y0, x1, y1 = bounds
        x, y = point(x0, y1)
        sheet.rect(x, y, (x1 - x0) * scale, (y1 - y0) * scale, fill, stroke, sw)

    region([-12, -16, 12, 16], "#e7eeec", INK, 1.4)
    for zone in PLAN["zones"]:
        region(zone["bounds"], ZONE_COLORS[zone["id"]], "#aab6b0", 0.75)
    for item in PLAN["walk_surfaces"]:
        if item["kind"] in {"step", "ramp"}:
            color = "#f6e8cb" if item["public"] else "#b5a1d0"
            region(item["bounds"], color, "#9b8f73", 0.75)
    for box in PLAN["collision_boxes"]:
        x0, y0, z0 = box["min"]
        x1, y1, _ = box["max"]
        if z0 >= 3:
            continue
        if box["kind"] == "architecture":
            region([x0, y0, x1, y1], "#33464a")
        if box["kind"] == "furniture":
            region([x0, y0, x1, y1], "#946b55", "#754b39", 1)
    for x, y in ((-5, 14.95), (5, 14.95)):
        px, py = point(x, y)
        sheet.dot(px, py, 2, INK)

    for route in PLAN["routes"]:
        if route["id"].endswith("Steps"):
            continue
        sheet.path([point(x, y) for x, y, _ in route["points"]], TEAL, 2.8, "7 5", True)
    ax, ay = point(0, 16.8)
    bx, by = point(0, -17.1)
    sheet.line(ax, ay, bx, by, "#6c7984", 1.2, "2 5")
    sheet.text(ax + 12, ay + 7, "A′", 15, MUTED, weight=700)
    sheet.line(bx, by, bx + 81, by, "#6c7984", 1.2, "2 5")
    sheet.text(bx + 86, by + 6, "A", 15, MUTED, weight=700)
    for marker in PLAN["markers"]:
        if marker["id"] in {"Spawn", "BarApproach", "FrontLoungeApproach", "AudienceREF04"}:
            sheet.dot(*point(*marker["position"][:2]), radius=5)

    for x, y, title, sub in ((0, 14.6, "백스테이지", "깊이 3.50"),
                              (0, 10.5, "DJ 무대", "14.00 × 5.00 · +0.75"),
                              (0, 0.1, "댄스 플로어", "14.00 × 18.00 · ±0.00"),
                              (-8.25, -10.95, "좌측 곡면 라운지", ""),
                              (7.05, -15.2, "우측 바", ""),
                              (0, -13.8, "중앙 입구", "±0.00")):
        px, py = point(x, y)
        sheet.text(px, py, title, 17, INK, "middle", 700)
        if sub:
            sheet.text(px, py + 19, sub, 12, MUTED, "middle")

    for x in (-9, 9):
        for y, title in ((1.5, "라운지 +0.45"), (-7.4, "1:12 경사로")):
            px, py = point(x, y)
            sheet.text(px - 9, py, title, 13, AMBER, "middle", 700,
                       f'transform="rotate(-90 {px-9} {py})"')

    for side in (-1, 1):
        px, py = point(side * 12, 16)
        sheet.line(px, py, px, 193, GRID)
    sheet.hdim(point(-12, 0)[0], point(12, 0)[0], 194, "실내 폭 24.00 m")
    for rr in (16, -16):
        px, py = point(-12, rr)
        sheet.line(94, py, px, py, GRID)
    sheet.vdim(94, point(0, 16)[1], point(0, -16)[1], "실내 깊이 32.00 m")
    sheet.hdim(point(-2.3, 0)[0], point(2.3, 0)[0], 1120, "출입 유효 폭 4.60 m")

    sheet.line(812, 194, 812, 1125, GRID)
    sheet.notes(850, 228, "공간 구획", ["전면 좌측 곡면 라운지와 우측 바를 배치.",
                                          "중앙 플로어를 두 개의 측면 라운지가 둘러쌈.",
                                          "후면 무대 뒤에 보조 공간과 스태프 통로 배치."])
    sheet.notes(850, 355, "관객 동선", ["녹색 파선은 테스트용 이동 중심선.",
                                          "입구 → 로비 → 플로어 순환 → 로비.",
                                          "좌우 분기에서 경사로·계단으로 라운지 연결.",
                                          "무대 접근 계단은 스태프 구획으로 표시."])
    sheet.notes(850, 501, "높이와 유효 폭", ["라운지 보행면 +0.45, 무대 보행면 +0.75.",
                                                "경사로 폭 1.60, 길이 5.40, 기울기 1:12.",
                                                "측면 계단 폭 1.80, 단 높이 0.15.",
                                                "중앙 경로는 문턱 단차 없이 연결."])
    sheet.notes(850, 647, "범례", ["짙은 회색  벽·기둥", "갈색  소파·테이블·바의 점유 범위",
                                    "보라  무대 및 접근 계단", "녹색 점  스폰·접근점·스케일 기준"])
    sheet.text(850, 811, "↑  +Y / 후면 무대", 17, TEAL, weight=700)
    sheet.text(850, 843, "→  +X / 입구에서 본 오른쪽", 14, MUTED)
    sheet.line(850, 912, 985, 912, INK, 3)
    for x in (850, 917.5, 985):
        sheet.line(x, 906, x, 918, INK, 1.5)
    for x, label in ((850, "0"), (917.5, "2.5"), (985, "5 m")):
        sheet.text(x, 935, label, 13, MUTED, "middle")
    sheet.text(850, 1085, "치수·높이는 사용자 검토용 잠정안.", 15, INK, weight=700)
    sheet.text(850, 1108, "종단면과 공간 좌표는 같은 미터 기준을 사용.", 14, MUTED)
    sheet.line(56, 1147, 1274, 1147, GRID)
    sheet.text(56, 1173, "REF-01 건축 기준  •  REF-04 플레이 시야 기준", 14, MUTED)
    sheet.save("floor_plan.svg")


def section():
    sheet = Sheet(1330, 735, "A–A′ 종단면도", "입구에서 후면 무대까지  ·  +Y 방향  ·  수평·수직 동일 척도  ·  단위 m")
    scale = 32.5

    def point(y, z):
        return 675 + y * scale, 438 - z * scale

    def block(y0, y1, z0, z1, fill, label=None):
        x, y = point(y0, z1)
        sheet.rect(x, y, (y1 - y0) * scale, (z1 - z0) * scale, fill, INK, .9)
        if label:
            sheet.text(x + 5, y - 5, label, 13, MUTED)

    block(-16, 16, -.18, 0, "#526268")
    block(-16, 16, 6, 6.25, "#526268", "천장 하부 +6.00")
    block(-16.3, -16, 3.7, 6, "#526268")
    block(-13.35, -12.95, 3.7, 4.16, "#526268", "포털 상부")
    block(16, 16.3, 0, 6, "#526268")
    block(7.5, 12.5, 0, .75, "#ad98cc")
    block(12.5, 12.74, 0, 5.05, "#526268")
    block(12.08, 12.34, 1.56, 4.80, "#7756a1")
    lx, ly = point(12.27, 4.8)
    sheet.text(lx - 9, ly - 6, "LED 월", 13, MUTED, "end")
    for y in (-7.6, -1.3, 5.0, 10.3):
        block(y - .21, y + .21, 5.07, 5.52, "#526268")
        block(y - .14, y + .14, 4.80, 5.09, "#526268")

    guide_y = next(marker for marker in PLAN["markers"] if marker["id"] == "AudienceREF04")["position"][1]
    first, second = point(guide_y, 1.62), point(12.24, 3.45)
    sheet.path([first, second], TEAL, 2.2, "6 4", True)
    sheet.dot(*first, 4)
    px, py = point(guide_y, 1.75)
    sheet.line(px, py, *point(guide_y, 0), AMBER, 2)
    sheet.text(px - 8, py - 9, "키 1.75 / 눈높이 1.62", 13, INK, "end", 700)
    cx, cy = point(-10.85, 2.4)
    sheet.dot(cx, cy, 4, VIOLET)
    sheet.text(cx - 7, cy - 9, "REF-04 +2.40", 13, VIOLET, "end", 700)

    sheet.vdim(109, point(0, 6)[1], point(0, 0)[1], "6.00 m")
    portal_y = point(-13.15, 0)[0] + 12
    sheet.vdim(portal_y, point(0, 3.7)[1], point(0, 0)[1], "3.70 m")
    sheet.hdim(point(-16, 0)[0], point(16, 0)[0], 502, "실내 종단 길이 32.00 m")
    sheet.hdim(point(7.5, 0)[0], point(12.5, 0)[0], 473, "무대 5.00 m")
    sheet.text(point(8, 0)[0], point(0, .75)[1] - 13, "무대 +0.75", 14, VIOLET, weight=700)
    sheet.text(point(12.9, 0)[0], point(0, .75)[1] - 13, "후면 보조 공간", 14, MUTED)
    sheet.text(56, 218, "A", 17, TEAL, weight=700)
    sheet.text(1252, 218, "A′", 17, TEAL, weight=700)

    ramp = next(surface for surface in PLAN["walk_surfaces"] if surface["id"] == "EastRamp")
    ramp_y0, ramp_y1 = ramp["bounds"][1], ramp["bounds"][3]
    sheet.line(56, 525, 1274, 525, GRID)
    sheet.notes(56, 564, "측면 라운지 경사로", ["무단차 중앙 경로에서 양측 라운지로 접근.",
                                                 "길이 5.40 / 상승 0.45 / 유효 폭 1.60."])
    sx = 710
    ry = 655
    length_px = (ramp_y1 - ramp_y0) * scale
    rise_px = ramp["z1"] * scale
    sheet.line(sx - 65, ry, sx, ry, INK, 2)
    sheet.line(sx, ry, sx + length_px, ry - rise_px, AMBER, 2.5)
    sheet.line(sx + length_px, ry - rise_px, sx + length_px + 220, ry - rise_px, INK, 2)
    sheet.text(sx + length_px / 2, ry - 28, "1:12", 14, AMBER, "middle", 700)
    sheet.text(sx + length_px + 93, ry - rise_px - 12, "+0.45", 14, INK, "middle", 700)
    sheet.hdim(sx, sx + length_px, 692, "5.40 m")
    sheet.text(56, 700, "치수·높이 잠정안  ·  시선 표시점은 인체 검증용", 14, MUTED)
    sheet.save("longitudinal_section.svg")


if __name__ == "__main__":
    floor_plan()
    section()

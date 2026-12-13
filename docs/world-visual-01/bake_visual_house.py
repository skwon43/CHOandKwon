"""Extend the venue's shared static atlas with the visual pass's practical fixtures."""

from argparse import ArgumentParser
from math import pi
from pathlib import Path
import sys

HERE = Path(__file__).resolve().parent
sys.dont_write_bytecode = True
sys.path[:0] = [str(HERE), str(HERE.parent / "world-polish-01")]

from build_visual import PENDANT_LIP, PENDANT_X, PENDANT_Y
from bake_polish_house import MODEL, polish_receiver, run


def receiver_zone(name):
    if name == "Visual | Recessed DJ fascia":
        return "stage"
    return polish_receiver(name)


def additional_practicals(area, plan):
    tungsten = (1.0, 0.58, 0.26)
    for i, y in enumerate(PENDANT_Y, 1):
        area(f"Bake | Brass pendant {i}", (PENDANT_X, y, PENDANT_LIP - .035),
             (0, 0, -1), tungsten, 27, .29, .29)

    area("Bake | Counter apron reveal", (10.41, -13.05, .955), (-.23, 0, -1),
         tungsten, 14, 4.22, .036, pi / 2)

    for item in plan["collision_boxes"]:
        name = item["id"]
        if "TerraceEdge" not in name:
            continue
        side = 1 if name.startswith("East") else -1
        lo, hi = item["min"], item["max"]
        length = hi[1] - lo[1]
        height = .248 if name.endswith("Edge1") else .367
        area(f"Bake | {name} reveal", (side * 8.166, (lo[1] + hi[1]) / 2, height),
             (-side * .36, 0, -1), tungsten, 6.4 * length, length - .08, .024, pi / 2)

    for side in (-1, 1):
        area(f"Bake | Stage stair cascade {side}", (side * 5.70, 6.56, .421),
             (0, -.50, -1), tungsten, 7.8, 1.54, .028)

    area("Bake | Booth violet facade inset", (0, 9.45, 1.529), (0, -.31, -1),
         (.51, .20, 1.0), 9.6, 3.34, .030)


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--model", type=Path, default=MODEL)
    parser.add_argument("--plan", type=Path, default=MODEL.parent / "art-03/club_plan.json")
    parser.add_argument("--output-dir", type=Path, required=True)
    parser.add_argument("--resolution", type=int, default=1024)
    parser.add_argument("--samples", type=int, default=24)
    parser.add_argument("--threads", type=int, default=6)
    run(parser.parse_args(sys.argv[sys.argv.index("--") + 1:]),
        supplemental=additional_practicals, zone_for=receiver_zone)

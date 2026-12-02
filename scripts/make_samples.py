"""Generate FICTIONAL training drawings: samples/RCN_training_drawings.pdf (site plan + elevations) and a DXF.
Deliberate issues: front setback 4.0 m (estate needs 4.5), garage 48% of frontage, site coverage 58.5%,
height stated 8.6 m on site plan vs 9.4 m on elevations (conflict), ceiling 2440 mm (builder std 2550),
no BAL rating, no AHD levels, no landscape plan, north point unlabelled."""
from pathlib import Path

import ezdxf
from reportlab.lib.pagesizes import A3, landscape
from reportlab.pdfgen import canvas

OUT = Path(__file__).resolve().parent.parent / "samples"
W, H = landscape(A3)


def title_block(c, drawing, sheet, scale):
    c.setLineWidth(1)
    c.rect(20, 20, W - 40, H - 40)
    c.rect(880, 20, 290, 150)
    lines = ["REALCOGNITA - RCN DESIGNGUARD TRAINING SAMPLE", "FICTIONAL - NOT FOR CONSTRUCTION",
             "PROJECT: LOT 214 EXAMPLE COURT, RIVERBEND VIC (FICTIONAL)", "CLIENT: DEMO BUILDER CO (FICTIONAL)",
             f"DRAWING: {drawing}   SHEET {sheet}", f"SCALE {scale} @ A3", "REV: B   DATE: 01/12/2026"]
    c.setFont("Helvetica-Bold", 9)
    c.drawString(890, 152, lines[0])
    c.setFont("Helvetica", 8)
    for i, ln in enumerate(lines[1:]):
        c.drawString(890, 134 - i * 17, ln)


def site_plan(c):
    title_block(c, "SITE PLAN", "01", "1:200")
    c.setFont("Helvetica-Bold", 14)
    c.drawString(50, 790, "SITE PLAN")
    k = 18  # pt per metre
    lx, ly, lw, ld = 250, 120, 12.5 * k, 35.84 * k
    c.setLineWidth(1.4)
    c.setDash(6, 3)
    c.rect(lx, ly, lw, ld)
    c.setDash()
    hx, hy, hw, hd = lx + 1.0 * k, ly + 4.0 * k, 10.0 * k, 26.2 * k
    c.setLineWidth(2)
    c.rect(hx, hy, hw, hd)
    c.setLineWidth(1)
    c.rect(hx + hw - 6.0 * k, hy, 6.0 * k, 6.0 * k)
    c.setFont("Helvetica", 8)
    c.drawString(hx + hw - 6.0 * k + 8, hy + 50, "GARAGE WIDTH 6.0 m")
    c.drawString(hx + 40, hy + 260, "PROPOSED DWELLING")
    c.drawString(lx + 30, ly + 30, "FRONT SETBACK 4.0 m")
    c.drawString(150, 420, "SIDE SETBACK 1.0 m")
    c.line(232, 423, hx, 423)
    c.drawString(482, 420, "SIDE SETBACK 1.5 m")
    c.drawString(lx + 40, hy + hd + 40, "REAR SETBACK 5.6 m")
    c.drawString(lx, ly - 25, "EXAMPLE COURT (FICTIONAL STREET)")
    # north arrow graphic, deliberately only labelled "N"
    c.line(720, 700, 720, 760)
    c.line(712, 745, 720, 760)
    c.line(728, 745, 720, 760)
    c.drawString(716, 765, "N")
    c.setFont("Helvetica-Bold", 10)
    c.drawString(560, 640, "SITE DATA")
    c.setFont("Helvetica", 9)
    for i, ln in enumerate(["SITE AREA: 448 m²", "BUILDING FOOTPRINT: 262 m²", "PERMEABLE AREA: 96 m²",
                            "FRONTAGE: 12.5 m", "BUILDING HEIGHT: 8.6 m", "ZONE: GRZ1   OVERLAY: BMO"]):
        c.drawString(560, 620 - i * 16, ln)


def elevations(c):
    title_block(c, "ELEVATIONS", "02", "1:100")
    c.setFont("Helvetica-Bold", 14)
    c.drawString(50, 790, "ELEVATIONS")
    for x0, name in ((80, "FRONT ELEVATION"), (470, "SIDE ELEVATION")):
        c.setLineWidth(1)
        c.line(x0 - 20, 200, x0 + 340, 200)
        c.setLineWidth(1.6)
        c.rect(x0, 200, 300, 230)
        c.line(x0, 430, x0 + 150, 520)
        c.line(x0 + 150, 520, x0 + 300, 430)
        c.setFont("Helvetica-Bold", 9)
        c.drawString(x0, 175, name)
    c.setFont("Helvetica", 8)
    c.drawString(90, 540, "OVERALL HEIGHT 9.4 m")
    c.drawString(90, 410, "WALL HEIGHT 6.1 m")
    c.drawString(90, 300, "CEILING HEIGHT 2440 mm (GF)")
    c.drawString(90, 380, "CEILING HEIGHT 2590 mm (FF)")
    c.setFont("Helvetica-Bold", 10)
    c.drawString(880, 640, "NOTES")
    c.setFont("Helvetica", 9)
    for i, ln in enumerate(["NatHERS ENERGY RATING: 7.0 STAR", "STOREYS: 2",
                            "MATERIALS SCHEDULE: FACE BRICK (GF), RENDER (FF),", "  METAL ROOF SHEETING"]):
        c.drawString(880, 620 - i * 16, ln)


def main():
    OUT.mkdir(exist_ok=True)
    c = canvas.Canvas(str(OUT / "RCN_training_drawings.pdf"), pagesize=(W, H))
    c.setTitle("RCN DesignGuard training drawings (fictional)")
    site_plan(c)
    c.showPage()
    elevations(c)
    c.showPage()
    c.save()

    doc = ezdxf.new()
    msp = doc.modelspace()
    for i, t in enumerate(["SITE PLAN - DXF TRAINING SAMPLE (FICTIONAL)", "SITE AREA 512 m2", "BUILDING FOOTPRINT 250 m2",
                           "FRONT SETBACK 5.0 m", "SIDE SETBACK 1.2 m", "REAR SETBACK 4.0 m", "SCALE 1:200", "REV: A"]):
        msp.add_text(t, dxfattribs={"height": 0.35, "insert": (2, 30 - i * 1.5)})
    msp.add_lwpolyline([(0, 0), (16, 0), (16, 32), (0, 32), (0, 0)])
    doc.saveas(OUT / "RCN_training_site.dxf")
    print("Samples written to", OUT)


if __name__ == "__main__":
    main()

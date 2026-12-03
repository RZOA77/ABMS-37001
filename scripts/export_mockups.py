"""Convert design-canvas mockups (*.dc.html) into plain, standalone HTML pages.

Usage: python3 export_mockups.py <mockups_dir> <out_dir>
"""
import html, json, re, sys
from pathlib import Path

src, out = Path(sys.argv[1]), Path(sys.argv[2])
out.mkdir(parents=True, exist_ok=True)

NAV = [
    ("home", "Home", "Main", "*"),
    ("mydecl", "My declarations", "MyDeclarations", "staff manager compliance investigator management"),
    ("register", "Declarations register", "DeclarationRegister", "manager compliance"),
    ("risks", "Risk register", "RiskRegister", "compliance management"),
    ("thirdparties", "Third parties", "ThirdParties", "compliance"),
    ("cases", "Cases", "CaseList", "compliance investigator"),
    ("dashboard", "Dashboard", "Dashboard", "compliance management"),
    ("evidence", "Evidence pack", "EvidencePack", "compliance management"),
    ("policies", "Policies", "Policies", "*"),
    ("policyadmin", "Policy management", "PolicyManagement", "compliance"),
    ("users", "Users", "Users", "admin compliance"),
]
PEOPLE = {
    "staff": ("Aisyah Rahman", "Staff"), "manager": ("Daniel Tan", "Line manager"),
    "compliance": ("Priya Nair", "Compliance officer"), "investigator": ("Hafiz Ismail", "Investigator"),
    "management": ("Lim Wei Ming", "Top management"), "admin": ("Siti Aminah", "Administrator"),
}
ON = "display:flex;align-items:center;min-height:42px;padding:0 12px;border-radius:8px;background:#1E4468;color:#FFFFFF;font-weight:600;font-size:14px;text-decoration:none"
OFF = "display:flex;align-items:center;min-height:42px;padding:0 12px;border-radius:8px;color:#C9D6E3;font-weight:500;font-size:14px;text-decoration:none"


def sidebar(role, active):
    links = []
    for key, label, page, roles in NAV:
        if roles != "*" and role not in roles.split():
            continue
        if role == "manager" and key == "register":
            label = "Team declarations"
        cur = ' aria-current="page"' if key == active else ""
        links.append(f'<a href="{page}.html"{cur} style="{ON if key == active else OFF}">{label}</a>')
    name, label = PEOPLE[role]
    return (
        '<div style="box-sizing:border-box;width:100%;background:#0F2A43;color:#E6EDF5;padding:24px 14px;display:flex;flex-direction:column;gap:28px;font-family:Inter,system-ui,sans-serif">'
        '<div style="display:flex;gap:10px;align-items:center;padding:0 8px"><div style="width:34px;height:34px;border-radius:8px;background:#E8B04B;color:#0F2A43;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:14px">AB</div>'
        '<div><div style="font-weight:700;font-size:16px;color:#FFFFFF">ABMS</div><div style="font-size:12px;color:#B7C6D6">[Organisation name]</div></div></div>'
        f'<nav aria-label="Main" style="display:flex;flex-direction:column;gap:2px">{"".join(links)}</nav>'
        f'<div style="margin-top:auto;border-top:1px solid #24496D;padding:16px 8px 0;display:flex;flex-direction:column;gap:4px"><div style="font-weight:600;font-size:14px;color:#FFFFFF">{name}</div>'
        f'<div style="font-size:12px;color:#B7C6D6">{label}</div><a href="SignIn.html" style="margin-top:8px;font-size:13px;color:#C9D6E3">Sign out</a></div></div>'
    )


canvas = json.loads((src / "canvas.json").read_text())
boards = canvas["boards"]
pages = []
for f in sorted(src.glob("*.dc.html")):
    stem = f.name[: -len(".dc.html")]
    if stem == "Sidebar":
        continue
    text = f.read_text()
    title = re.search(r"<title>(.*?)</title>", text, re.S).group(1)
    helmet = re.search(r"<helmet>(.*?)</helmet>", text, re.S).group(1).strip()
    body = re.search(r"</helmet>(.*?)</x-dc>", text, re.S).group(1).strip()
    body = re.sub(
        r'<dc-import name="Sidebar" role="(\w+)" active="(\w+)"[^>]*></dc-import>',
        lambda m: sidebar(m.group(1), m.group(2)), body)
    body = re.sub(r'href="([A-Za-z]+)\.dc\.html', r'href="\1.html', body)
    if "{{" in body or "<dc-import" in body or "<sc-" in body:
        sys.exit(f"Unconverted template syntax left in {f.name}")
    label = boards[f.name]["title"]
    page = f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>{title}</title>
{helmet}
</head>
<body>
<div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:6px 16px;background:#FFF4DB;color:#6B4500;font:600 12px Inter,system-ui,sans-serif;border-bottom:1px solid #EFD18B">
<span>Mockup {html.escape(label)}</span><a href="index.html" style="color:#6B4500">All mockups</a>
</div>
{body}
</body>
</html>
"""
    (out / f"{stem}.html").write_text(page)
    pages.append((label, stem))

pages.sort()
rows = "\n".join(
    f'<li><a href="{stem}.html"><span>{html.escape(label[:2])}</span>{html.escape(label[3:])}</a></li>' for label, stem in pages)
(out / "index.html").write_text(f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>ABMS · Screen mockups</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&display=swap">
<style>
body{{margin:0;font-family:Inter,system-ui,sans-serif;color:#14202E;background:#F4F6F8}}
main{{max-width:760px;margin:0 auto;padding:40px 20px 64px}}
h1{{margin:0;font-size:30px}} p{{color:#5B6676;font-size:15px;line-height:1.5}}
ul{{list-style:none;margin:24px 0 0;padding:0;background:#FFF;border:1px solid #DDE3EA;border-radius:10px}}
li+li{{border-top:1px solid #EEF1F4}}
li a{{display:flex;gap:14px;padding:13px 18px;color:#12355B;text-decoration:none;font-weight:600;font-size:15px}}
li a:hover{{background:#EEF4FA}} li span{{color:#5B6676;font-weight:500;width:22px}}
</style>
</head>
<body>
<main>
<h1>ABMS screen mockups</h1>
<p>Static design mockups of all {len(pages)} screens. Names and figures are invented. The menus and buttons link between screens.
For the working prototype, go to the <a href="/">clickable app</a>.</p>
<ul>
{rows}
</ul>
</main>
</body>
</html>
""")
print(f"exported {len(pages)} screens + index to {out}")

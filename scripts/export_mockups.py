"""Convert design-canvas mockups (*.dc.html) into plain, standalone HTML pages.

Usage: python3 export_mockups.py <mockups_dir> <out_dir>
"""
import html, json, re, sys
from pathlib import Path

src, out = Path(sys.argv[1]), Path(sys.argv[2])
out.mkdir(parents=True, exist_ok=True)

HOMES = {"staff": "HomeStaff", "manager": "Main", "compliance": "HomeCompliance",
         "investigator": "HomeInvestigator", "admin": "HomeAdmin"}
NAV = [
    ("home", "Home", "Main", "staff manager compliance investigator admin"),
    ("mydecl", "My declarations", "MyDeclarations", "staff manager compliance investigator management"),
    ("register", "Declarations register", "DeclarationRegister", "manager compliance"),
    ("risks", "Risk register", "RiskRegister", "compliance management"),
    ("thirdparties", "Third parties", "ThirdParties", "compliance"),
    ("cases", "Cases", "CaseList", "compliance investigator"),
    ("dashboard", "Dashboard", "Dashboard", "compliance management"),
    ("evidence", "Evidence pack", "EvidencePack", "compliance management"),
    ("policies", "Policies", "Policies", "*"),
    ("policyadmin", "Policy management", "PolicyManagement", "compliance"),
    ("limits", "Gift limits", "GiftLimits", "compliance"),
    ("users", "Users", "Users", "admin compliance"),
    ("audit", "Audit log", "AuditLog", "compliance admin"),
]
# Boards whose live logic can't run in a static page: the values the export renders them with.
STATIC = {
    "NewRisk": {"lik": "3", "imp": "4", "score": "12", "isHigh": True, "isMed": False, "isLow": False},
}
PEOPLE = {
    "staff": ("Aisyah Rahman", "Staff"), "manager": ("Daniel Tan", "Line manager"),
    "compliance": ("Priya Nair", "Compliance officer"), "investigator": ("Hafiz Ismail", "Investigator"),
    "management": ("Lim Wei Ming", "Top management"), "admin": ("Siti Aminah", "Administrator"),
}
ON = "display:flex;align-items:center;min-height:42px;padding:0 12px;border-radius:8px;background:#1E4468;color:#FFFFFF;font-weight:600;font-size:14px;text-decoration:none"
OFF = "display:flex;align-items:center;min-height:42px;padding:0 12px;border-radius:8px;color:#C9D6E3;font-weight:500;font-size:14px;text-decoration:none"


def render_static(body, vals):
    """Freeze a board at fixed values: keep true sc-if branches, select options, fill holes."""
    body = re.sub(r'<sc-if value="\{\{(\w+)\}\}"[^>]*>(.*?)</sc-if>',
                  lambda m: m.group(2) if vals[m.group(1)] else "", body, flags=re.S)
    body = re.sub(r'\s+on\w+="\{\{\w+\}\}"', "", body)

    def select(m):
        inner = m.group(3).replace(f'value="{vals[m.group(2)]}"', f'value="{vals[m.group(2)]}" selected', 1)
        return m.group(1) + inner
    body = re.sub(r'(<select[^>]*?)\s+value="\{\{(\w+)\}\}"([^>]*>.*?</select>)',
                  lambda m: select(m), body, flags=re.S)
    return re.sub(r"\{\{(\w+)\}\}", lambda m: html.escape(str(vals[m.group(1)])), body)


def sidebar(role, active):
    links = []
    for key, label, page, roles in NAV:
        if roles != "*" and role not in roles.split():
            continue
        if key == "home":
            page = HOMES[role]
        if role == "manager" and key == "register":
            label, page = "Team declarations", "TeamDeclarations"
        cur = ' aria-current="page"' if key == active else ""
        links.append(f'<a href="{page}.html"{cur} style="{ON if key == active else OFF}">{label}</a>')
    name, label = PEOPLE[role]
    return (
        '<div style="box-sizing:border-box;width:100%;background:#0F2A43;color:#E6EDF5;padding:24px 14px;display:flex;flex-direction:column;gap:28px;font-family:Inter,system-ui,sans-serif">'
        '<div style="display:flex;gap:10px;align-items:center;padding:0 8px"><div style="width:34px;height:34px;border-radius:8px;background:#E8B04B;color:#0F2A43;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:14px">AB</div>'
        '<div><div style="font-weight:700;font-size:16px;color:#FFFFFF">ABMS</div><div style="font-size:12px;color:#B7C6D6">[Organisation name]</div></div></div>'
        f'<nav aria-label="Main" style="display:flex;flex-direction:column;gap:2px">{"".join(links)}</nav>'
        f'<div style="margin-top:auto;border-top:1px solid #24496D;padding:16px 8px 0;display:flex;flex-direction:column;gap:4px"><div style="font-weight:600;font-size:14px;color:#FFFFFF">{name}</div>'
        f'<div style="font-size:12px;color:#B7C6D6">{label}</div><div style="margin-top:8px;display:flex;gap:16px;font-size:13px"><a href="MyProfile.html" style="color:#C9D6E3">My profile</a><a href="SignIn.html" style="color:#C9D6E3">Sign out</a></div></div></div>'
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
    if stem in STATIC:
        body = render_static(body, STATIC[stem])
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
{body}
</body>
</html>
"""
    (out / f"{stem}.html").write_text(page)
    pages.append((label, stem))

# The site opens on the sign-in screen, like the live app would.
(out / "index.html").write_text((out / "SignIn.html").read_text())
print(f"exported {len(pages)} screens to {out}; index.html opens on Sign in")

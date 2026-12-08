import os, shutil
S="_as_received"
M={
"cache.py":"HANDOFF.md",
"00001.bin":"visualizer/FORMAT.md","00002.bin":"visualizer/make_example_data.py","00003.bin":"visualizer/README.md",
"00004.bin":"visualizer/record.yml","00005.bin":"visualizer/serve.py",
"measure.js":"visualizer/recorder/quantities.py","model.js":"visualizer/recorder/record.py",
"newpanel.js":"visualizer/recorder/store.py","panel1d.js":"visualizer/recorder/vis.py",
"ui.js":"visualizer/viewer/index.html","settings.js":"visualizer/viewer/datamgr.html","vars.js":"visualizer/viewer/style.css",
"views.js":"visualizer/viewer/js/app.js","katex.min.css":"visualizer/viewer/js/data.js","katex.min.js":"visualizer/viewer/js/datamgr.js",
"LICENSE":"visualizer/viewer/js/fit.js","KaTeX_AMS-Regular.woff2":"visualizer/viewer/js/latex.js",
"KaTeX_Caligraphic-Bold.woff2":"visualizer/viewer/js/lines.js","KaTeX_Caligraphic-Regular.woff2":"visualizer/viewer/js/mathtext.js",
"KaTeX_Fraktur-Bold.woff2":"visualizer/viewer/js/measure.js","KaTeX_Fraktur-Regular.woff2":"visualizer/viewer/js/model.js",
"KaTeX_Main-Bold.woff2":"visualizer/viewer/js/newpanel.js","KaTeX_Main-BoldItalic.woff2":"visualizer/viewer/js/panel1d.js",
"KaTeX_Main-Italic.woff2":"visualizer/viewer/js/panel2d.js","KaTeX_Main-Regular.woff2":"visualizer/viewer/js/render.js",
"KaTeX_Math-BoldItalic.woff2":"visualizer/viewer/js/settings.js","KaTeX_Math-Italic.woff2":"visualizer/viewer/js/ui.js",
"KaTeX_SansSerif-Bold.woff2":"visualizer/viewer/js/vars.js","KaTeX_SansSerif-Italic.woff2":"visualizer/viewer/js/views.js",
"KaTeX_Size2-Regular.woff2":"visualizer/viewer/vendor/katex/katex.min.css","KaTeX_Size3-Regular.woff2":"visualizer/viewer/vendor/katex/katex.min.js",
"KaTeX_Size4-Regular.woff2":"visualizer/viewer/vendor/katex/LICENSE",
"KaTeX_Size4-Regular (23).woff2":"visualizer/viewer/vendor/mathlive/LICENSE.txt",
"KaTeX_Typewriter-Regular (24).woff2":"visualizer/viewer/vendor/mathlive/mathlive.min.mjs",
"__init__.py":"claude_work/datamgr/README.md","epar_along.py":"claude_work/datamgr/__init__.py",
"Epar_over_B.py":"claude_work/datamgr/__main__.py","data.py":"claude_work/datamgr/adopt.py","groups.py":"claude_work/datamgr/axes.py",
"manage.py":"claude_work/datamgr/cache.py","README.md":"claude_work/datamgr/catalog.py","registry.py":"claude_work/datamgr/check.py",
"runs.py":"claude_work/datamgr/config.py","save.py":"claude_work/datamgr/data.py","status.py":"claude_work/datamgr/groups.py",
"store.py":"claude_work/datamgr/manage.py","__main__.py":"claude_work/datamgr/registry.py","Bphi_over_B.py":"claude_work/datamgr/runs.py",
"Bphi_surface.py":"claude_work/datamgr/save.py","B_along.py":"claude_work/datamgr/status.py","drive_twist.py":"claude_work/datamgr/store.py",
"index.json":"claude_work/datamgr/tools/__init__.py","README (2).md":"claude_work/datamgr/tools/energetics.py",
"record.yml":"claude_work/datamgr/tools/fieldlines.py","serve.py":"claude_work/datamgr/tools/twist_rates.py",
}
meth={"energetics.py":"twist_rate","fieldlines.py":"twist_rate_drive","FORMAT.md":"untwist_time_line","I_along.py":"Bphi_over_B",
"__init__ (1).py":"untwist_time","jpar_over_B_along.py":"Bphi_surface","line_current.py":"B_along","line_jpar.py":"drive_twist",
"line_voltage.py":"epar_along","make_example_data.py":"untwist_time_line_voltage","number_density.py":"Epar_over_B","ohmic_power.py":"I_along",
"phi_along.py":"jpar_over_B_along","Psi.py":"line_current","twist_angle.py":"line_jpar","twist_energy_lines.py":"number_density",
"twist_energy.py":"line_voltage","twist_energy_rate.py":"ohmic_power","twist_rate_drive.py":"Psi","twist_rate.py":"phi_along",
"twist_rates.py":"twist_rate_voltage","twist_rate_voltage.py":"twist_angle","untwist_time_line.py":"twist_energy_lines",
"untwist_time_line_voltage.py":"twist_energy_rate","untwist_time.py":"twist_energy"}
for k,v in meth.items(): M[k]=f"claude_work/datamgr/methods/{v}.py"
fonts={"KaTeX_AMS-Regular (5).woff2":"Fraktur-Bold","KaTeX_Caligraphic-Bold (6).woff2":"Fraktur-Regular","KaTeX_Caligraphic-Regular (7).woff2":"Main-Bold",
"KaTeX_Fraktur-Bold (8).woff2":"Main-BoldItalic","KaTeX_Fraktur-Regular (9).woff2":"Main-Italic","KaTeX_Main-Bold (10).woff2":"Main-Regular",
"KaTeX_Main-BoldItalic (11).woff2":"Math-BoldItalic","KaTeX_Main-Italic (12).woff2":"Math-Italic","KaTeX_Main-Regular (13).woff2":"SansSerif-Bold",
"KaTeX_Math-BoldItalic (14).woff2":"SansSerif-Italic","KaTeX_Math-Italic (15).woff2":"SansSerif-Regular","KaTeX_SansSerif-Bold (16).woff2":"Script-Regular",
"KaTeX_SansSerif-Italic (17).woff2":"Size1-Regular","KaTeX_SansSerif-Regular (18).woff2":"Size2-Regular","KaTeX_Script-Regular (19).woff2":"Size3-Regular",
"KaTeX_Size1-Regular (20).woff2":"Size4-Regular","KaTeX_Size2-Regular (21).woff2":"Typewriter-Regular","KaTeX_Typewriter-Regular.woff2":"AMS-Regular",
"LICENSE.txt":"Caligraphic-Bold","mathlive.min.mjs":"Caligraphic-Regular"}
for k,v in fonts.items(): M[k]=f"visualizer/viewer/vendor/katex/fonts/KaTeX_{v}.woff2"
M["00007.bin"]="visualizer/data/index.json"; M["00011.bin"]="visualizer/data/example-1/manifest.json"
assert len(set(M.values()))==len(M)
for k,v in M.items():
    assert os.path.exists(os.path.join(S,k)),k
    os.makedirs(os.path.dirname(v) or ".",exist_ok=True); shutil.copy2(os.path.join(S,k),v)
left=sorted(set(os.listdir(S))-set(M))
print(len(M),"placed;",len(left),"not placed:",left)

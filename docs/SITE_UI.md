# Shared site interface

Load `site-ui.css` after page-specific styles and add `data-site-ui="shared"`
to the body on pages using the shared navigation. This is the final interface
layer for the common palette, typography, content widths, header, controls and
footer. Change its `--ui-*` tokens to update the whole site.

Keep the main navigation in `navigation.js`. Language links use
`language-switch.js`; library and reader routes show a canonical English-only
utility row and never pass private forms through translation services.

Use the `ui-footer` markup shared by the portfolio pages. Keep page content and
scientific figures in their own stylesheets. The homepage identity and cube use
their existing colors; document pages keep their full-screen reading layout.

Shared-header pages load `rlk-cube.css`, `rlk-cube-geometry.js` and
`rlk-cube.js`. The script reuses the homepage interaction for a compact header
cube on other pages. It fits every rotation inside the available stage, supports
mouse/touch dragging and arrow keys, and honors reduced motion. Keep the
homepage name on its own grid row so it cannot run beneath the cube.

Verify with `python tests/site-ui.py` while serving the repository at
`http://127.0.0.1:8768/`, plus the existing library and reader browser checks
when changing shared form controls.

# The window that opens with Tackboard.dmg, for dmgbuild: see dmg.sh. Leave out its hide_extensions: that writes on the app itself, and its signature no longer holds. The sizes and places are the ones window.swift draws for.
import os.path

app = defines["app"]  # noqa: F821
name = os.path.basename(app)
files = [app]
symlinks = {"Applications": "/Applications"}
icon = os.path.join(app, "Contents/Resources/AppIcon.icns")
format = "ULFO"

background = defines["background"]  # noqa: F821
window_rect = ((240, 180), (720, 440))
default_view = "icon-view"
include_icon_view_settings = True
show_status_bar = show_tab_view = show_toolbar = show_pathbar = show_sidebar = show_icon_preview = False
arrange_by = None
label_pos = "bottom"
text_size = 13
icon_size = 144
icon_locations = {name: (207, 156), "Applications": (513, 156)}

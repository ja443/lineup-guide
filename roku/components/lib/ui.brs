' Colors and node helpers shared by every screen. The layout is for 1920x1080; Roku scales it down for 720p.

function uiColors() as object
    return {
        bg: "0x0E1219FF", row: "0x1A2230FF", rowAlt: "0x161D29FF", panel: "0x263042FF", line: "0x2A3240FF",
        white: "0xFFFFFFFF", text: "0xE8ECF2FF", soft: "0xC9D1DDFF", muted: "0xA3ADBDFF", dim: "0x8B96A8FF",
        focus: "0x2F6FD6FF", ring: "0x4F95FFFF", error: "0xFFB4A8FF", red: "0xD1361FFF", badge: "0x000000BB", clear: "0x00000000"
    }
end function

function uiFont(size as integer, bold = false as boolean) as object
    if m.uiFonts = invalid then m.uiFonts = {}
    key = size.toStr()
    if bold then key = key + "b"
    if m.uiFonts[key] = invalid
        font = CreateObject("roSGNode", "Font")
        font.uri = "pkg:/fonts/Inter-Regular.ttf"
        if bold then font.uri = "pkg:/fonts/Inter-SemiBold.ttf"
        font.size = size
        m.uiFonts[key] = font
    end if
    return m.uiFonts[key]
end function

function uiRect(parent as object, x as float, y as float, w as float, h as float, color as string) as object
    node = parent.createChild("Rectangle")
    node.translation = [x, y]
    node.width = w
    node.height = h
    node.color = color
    return node
end function

' One line of text, centered in the height h, that ends in "..." when it is too long for w. w = 0 is as wide as needed.
function uiLabel(parent as object, x as float, y as float, w as float, h as float, size as integer, color as string, bold = false as boolean) as object
    node = parent.createChild("Label")
    node.translation = [x, y]
    node.width = w
    node.height = h
    node.vertAlign = "center"
    node.font = uiFont(size, bold)
    node.color = color
    return node
end function

' Several lines of text, from the top.
function uiText(parent as object, x as float, y as float, w as float, lines as integer, size as integer, color as string) as object
    node = parent.createChild("Label")
    node.translation = [x, y]
    node.width = w
    node.wrap = true
    node.maxLines = lines
    node.lineSpacing = size * 0.3
    node.font = uiFont(size)
    node.color = color
    return node
end function

function uiPoster(parent as object, x as float, y as float, w as float, h as float, mode as string) as object
    node = parent.createChild("Poster")
    node.loadDisplayMode = mode
    node.loadWidth = w
    node.loadHeight = h
    node.translation = [x, y]
    node.width = w
    node.height = h
    return node
end function

' The app's name and a clock, at the top left. Returns the clock label for uiTick().
function uiBrand(parent as object) as object
    colors = uiColors()
    uiLabel(parent, 48, 34, 0, 46, 28, colors.white, true).text = "LINEUP"
    label = uiLabel(parent, 176, 34, 0, 46, 24, colors.dim)
    label.text = "|  " + clockLabel(nowSeconds())
    return label
end function

sub uiTick(label as object)
    text = "|  " + clockLabel(nowSeconds())
    if label.text <> text then label.text = text
end sub

function widthOf(label as object) as float
    return label.boundingRect().width
end function

function posterUrl(id as string, height as integer) as string
    return m.global.server + "/api/jf/Items/" + id.EncodeUriComponent() + "/Images/Primary?maxHeight=" + height.toStr() + "&quality=85&format=Jpg"
end function

' Joins the parts that aren't invalid or empty.
function joinParts(parts as object, separator as string) as string
    out = ""
    for each part in parts
        text = asText(part)
        if text <> ""
            if out <> "" then out = out + separator
            out = out + text
        end if
    end for
    return out
end function

function asText(value as dynamic) as string
    if value = invalid then return ""
    if GetInterface(value, "ifString") <> invalid then return value
    return value.toStr()
end function

function clampInt(value as integer, low as integer, high as integer) as integer
    if value > high then value = high
    if value < low then value = low
    return value
end function

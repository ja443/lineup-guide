' The bar over a live channel: what is on, and a menu with Info, CC, Last 4, Favorites and Audio.
' showBar() shows just the top part for a moment. openMenu() adds the menu, which then takes the keys.
' firetv/ has the same banner in InfoBanner.kt; keep the two alike.

sub init()
    m.LEFT = 72
    m.RIGHT = 1848
    m.PANEL_Y = 368
    m.PANEL_W = 1260
    m.PAD = 36
    m.ROW_H = 60
    m.MAX_ROWS = 6
    m.TABS = ["Info", "CC", "Last 4", "Favorites", "Audio"]

    m.colors = uiColors()
    m.soft = "0xDBE7FFFF"
    m.blue = "0x8FC0FFFF"

    m.shade = uiPoster(m.top, 0, 0, 1920, 640, "scaleToFill")
    m.shade.uri = "pkg:/images/banner-shade.png"
    uiLabel(m.top, m.LEFT, 60, 0, 46, 28, m.colors.white, true).text = "LINEUP"
    m.clock = uiLabel(m.top, 200, 60, 0, 46, 28, m.colors.white)
    m.title = uiLabel(m.top, 540, 52, 900, 60, 44, m.colors.white)
    m.details = uiLabel(m.top, 540, 118, 900, 40, 28, m.soft)
    m.logo = uiPoster(m.top, 1598, 116, 250, 76, "scaleToFit")
    m.logo.observeField("loadStatus", "onLogo")
    m.number = uiLabel(m.top, 1440, 124, 140, 60, 38, m.colors.white, true)
    m.number.horizAlign = "right"
    m.name = uiLabel(m.top, 1598, 124, 250, 60, 30, m.colors.white, true)

    m.menu = m.top.createChild("Group")
    uiRect(m.menu, m.LEFT, 248, m.RIGHT - m.LEFT, 3, "0x6FA8FFB0")
    m.tabLabels = []
    total = 0
    for each text in m.TABS
        label = uiLabel(m.menu, 0, 272, 0, 56, 34, m.soft)
        label.text = text
        m.tabLabels.push(label)
        total = total + widthOf(label)
    end for
    gap = (m.RIGHT - m.LEFT - total) / (m.TABS.count() - 1)
    x = m.LEFT
    m.tabCenters = []
    for each label in m.tabLabels
        w = widthOf(label)
        label.translation = [x, 272]
        m.tabCenters.push(x + w / 2)
        x = x + w + gap
    end for
    m.tabLine = uiRect(m.menu, 0, 328, 10, 5, "0x6FB4FFFF")

    m.panel = m.menu.createChild("Group")
    m.panelBox = uiRect(m.panel, 0, 0, m.PANEL_W, 100, "0x0A1F56E8")
    uiRect(m.panel, 0, 0, m.PANEL_W, 3, m.blue)
    m.caret = uiPoster(m.menu, 0, m.PANEL_Y - 21, 60, 24, "scaleToFill")
    m.caret.uri = "pkg:/images/banner-caret.png"
    m.text = uiText(m.panel, m.PAD, 28, m.PANEL_W - 2 * m.PAD, 6, 30, m.colors.white)
    m.rule = uiRect(m.panel, m.PAD, 0, m.PANEL_W - 2 * m.PAD, 2, "0x6FA8FF99")
    m.rowNodes = []
    for i = 0 to m.MAX_ROWS - 1
        row = { group: m.panel.createChild("Group") }
        row.box = uiRect(row.group, 0, 0, 10, m.ROW_H, m.colors.focus)
        row.label = uiLabel(row.group, 16, 0, 0, m.ROW_H, 30, m.colors.white)
        row.line = uiRect(row.group, 16, m.ROW_H - 9, 10, 5, "0x6FB4FFFF")
        m.rowNodes.push(row)
    end for

    m.hideTimer = m.top.createChild("Timer")
    m.hideTimer.repeat = false
    m.hideTimer.observeField("fire", "closeBanner")
    m.clockTimer = m.top.createChild("Timer")
    m.clockTimer.duration = 5
    m.clockTimer.repeat = true
    m.clockTimer.observeField("fire", "onClock")

    m.registry = CreateObject("roRegistrySection", "lineup")
    m.recent = readList("recent")
    m.favorites = readList("favorites")
    m.channel = invalid ' { key, title } from whoever tuned it
    m.shows = {} ' what the server said about each channel, by key
    m.tab = 0
    m.row = -1 ' -1 is the menu itself
    m.rows = []
    m.top.observeField("tracks", "onTracks")
    m.top.visible = false
end sub

' --- What the player asks for ---

sub setChannel(channel as object)
    if m.channel <> invalid and m.channel.key = channel.key then return
    m.channel = { key: channel.key, title: channel.title }
    list = [m.channel]
    for each other in m.recent
        if other.key <> channel.key and list.count() < 5 then list.push(other)
    end for
    m.recent = list
    writeList("recent", list)
    m.logo.uri = ""
end sub

sub showBar()
    if m.channel = invalid then return
    if not m.top.isOpen then m.menu.visible = false
    appear()
end sub

sub openMenu()
    if m.channel = invalid then return
    m.tab = 0
    m.row = -1
    m.top.isOpen = true
    m.menu.visible = true
    appear()
end sub

sub closeBanner()
    m.hideTimer.control = "stop"
    m.clockTimer.control = "stop"
    m.top.isOpen = false
    m.top.visible = false
end sub

sub appear()
    m.top.visible = true
    m.clockTimer.control = "start"
    stayAwhile()
    load()
    draw()
end sub

sub stayAwhile()
    m.hideTimer.control = "stop"
    m.hideTimer.duration = 4
    if m.top.isOpen then m.hideTimer.duration = 15
    m.hideTimer.control = "start"
end sub

' --- What is on ---

sub load()
    query = "key=" + m.channel.key.EncodeUriComponent()
    if m.top.isOpen
        for each list in [m.recent, m.favorites]
            for each other in list
                query = query + "&key=" + other.key.EncodeUriComponent()
            end for
        end for
    end if
    apiGet("/api/now?" + query, "onShows", { shape: "now" })
end sub

' Without an answer, as from an older server, the banner still has the channel's name.
sub onShows(event as object)
    response = event.getData()
    if not response.ok or type(response.data) <> "roAssociativeArray" then return
    for each channel in response.data.channels
        m.shows[channel.key] = channel
    end for
    draw()
end sub

function showOn(key as string) as dynamic
    channel = m.shows[key]
    if channel = invalid or channel.now = invalid or channel.now.stop <= nowSeconds() then return invalid
    return channel.now
end function

sub onClock()
    show = m.shows[m.channel.key]
    if show <> invalid and show.now <> invalid and show.now.stop <= nowSeconds() then load()
    draw()
end sub

sub onTracks()
    if m.top.visible then draw()
end sub

' --- Keys ---

function handleKey(key as string) as boolean
    if key = "back"
        closeBanner()
        return true
    end if
    if key = "left" or key = "right"
        by = 1
        if key = "left" then by = -1
        m.tab = clampInt(m.tab + by, 0, m.TABS.count() - 1)
        m.row = -1
    else if key = "down"
        m.row = clampInt(m.row + 1, -1, m.rows.count() - 1)
    else if key = "up"
        m.row = clampInt(m.row - 1, -1, m.rows.count() - 1)
    else if key = "OK"
        if m.row >= 0
            choose(m.rows[m.row])
        else if m.rows.count() > 0
            m.row = 0
        end if
    end if
    if m.top.isOpen
        stayAwhile()
        draw()
    end if
    return true
end function

sub choose(row as object)
    action = row.action
    if action.do = "favorite"
        toggleFavorite()
        return
    end if
    if action.do = "tune" or action.do = "moreInfo" then closeBanner()
    m.top.action = action
end sub

sub toggleFavorite()
    kept = []
    for each other in m.favorites
        if other.key <> m.channel.key then kept.push(other)
    end for
    if kept.count() = m.favorites.count() then kept.push(m.channel)
    m.favorites = kept
    writeList("favorites", kept)
end sub

' --- Looks ---

sub draw()
    m.clock.text = "|  " + clockLabel(nowSeconds())
    channel = m.shows[m.channel.key]
    show = showOn(m.channel.key)
    m.number.text = ""
    m.name.text = m.channel.title
    if channel <> invalid
        m.name.text = channel.name
        m.number.text = asText(channel.number)
        if asText(channel.logo) <> m.logo.uri then m.logo.uri = asText(channel.logo)
    end if
    m.name.visible = m.logo.loadStatus <> "ready"
    m.logo.visible = not m.name.visible

    if show = invalid
        m.title.text = m.channel.title
        m.details.text = ""
    else
        m.title.text = show.title
        m.details.text = joinParts([clockLabel(show.start) + " – " + clockLabel(show.stop), show.rating, joinParts(firstOf(show.categories, 3), ", ")], "  |  ")
    end if
    if m.menu.visible then drawMenu(show)
end sub

sub onLogo()
    if m.top.visible then draw()
end sub

sub drawMenu(show as dynamic)
    for i = 0 to m.tabLabels.count() - 1
        m.tabLabels[i].color = m.soft
        if i = m.tab then m.tabLabels[i].color = m.colors.white
    end for
    label = m.tabLabels[m.tab]
    m.tabLine.visible = m.row < 0
    m.tabLine.width = widthOf(label)
    m.tabLine.translation = [label.translation[0], 328]

    center = m.tabCenters[m.tab]
    x = clampInt(center - m.PANEL_W / 2, m.LEFT, m.RIGHT - m.PANEL_W)
    m.panel.translation = [x, m.PANEL_Y]
    m.caret.translation = [clampInt(center - 30, x, x + m.PANEL_W - 60), m.PANEL_Y - 21]

    body = panelFor(m.TABS[m.tab], show)
    m.rows = body.rows
    m.row = clampInt(m.row, -1, m.rows.count() - 1)

    y = 24
    m.text.visible = body.text <> ""
    m.text.text = body.text
    if body.text <> "" then y = 28 + m.text.boundingRect().height + 24
    m.rule.visible = body.text <> "" and m.rows.count() > 0
    m.rule.translation = [m.PAD, y - 6]
    if m.rule.visible then y = y + 8

    ' A long list scrolls to keep the chosen row on screen.
    first = clampInt(m.row - m.MAX_ROWS + 1, 0, 1000)
    for i = 0 to m.MAX_ROWS - 1
        node = m.rowNodes[i]
        row = m.rows[first + i]
        node.group.visible = row <> invalid
        if row <> invalid
            focused = first + i = m.row
            node.group.translation = [m.PAD - 16, y]
            node.label.width = 0
            node.label.text = row.text
            w = widthOf(node.label)
            node.label.width = m.PANEL_W - 2 * m.PAD
            node.box.visible = focused and not row.link
            node.box.width = m.PANEL_W - 2 * m.PAD + 32
            node.line.visible = row.link and focused
            node.line.width = w
            y = y + m.ROW_H
        end if
    end for
    m.panelBox.height = y + 20
end sub

' What a menu item shows: some text, and the rows that can be chosen.
function panelFor(chosen as string, show as dynamic) as object
    rows = []
    text = ""
    tracks = m.top.tracks
    if chosen = "Info"
        if show = invalid
            text = "There is no guide information for this channel right now."
        else
            text = describe(show)
            if show.itemId <> invalid then rows.push({ text: "More Info", link: true, action: { do: "moreInfo", id: show.itemId } })
        end if
    else if chosen = "CC"
        if tracks = invalid or tracks.captions.count() = 0
            text = "This channel has no closed captions right now."
        else
            rows.push(choice("Off", not tracks.captionsOn, { do: "captions", id: "" }))
            for each track in tracks.captions
                rows.push(choice(track.name, tracks.captionsOn and track.id = tracks.caption, { do: "captions", id: track.id }))
            end for
        end if
    else if chosen = "Last 4"
        for each other in m.recent
            if other.key <> m.channel.key and rows.count() < 4 then rows.push(channelRow(other))
        end for
        if rows.count() = 0 then text = "The last channels you watch show up here."
    else if chosen = "Favorites"
        toggle = "Add " + m.channel.title + " to Favorites"
        for each other in m.favorites
            if other.key = m.channel.key then toggle = "Remove " + m.channel.title + " from Favorites"
        end for
        rows.push({ text: toggle, link: false, action: { do: "favorite" } })
        for each other in m.favorites
            if other.key <> m.channel.key then rows.push(channelRow(other))
        end for
    else if tracks = invalid or tracks.audio.count() < 2
        text = "This channel has one audio track."
    else
        for each track in tracks.audio
            rows.push(choice(track.name, track.id = tracks.audioId, { do: "audio", id: track.id }))
        end for
    end if
    return { text: text, rows: rows }
end function

function choice(text as string, chosen as boolean, action as object) as object
    if chosen then text = text + "  ✓"
    return { text: text, link: false, action: action }
end function

function channelRow(channel as object) as object
    text = channel.title
    show = showOn(channel.key)
    if show <> invalid then text = text + "   |   " + show.title
    return { text: text, link: false, action: { do: "tune", key: channel.key, title: channel.title } }
end function

' "Pilot" (S1 E1). What happens in it.
function describe(show as object) as string
    episode = asText(show.subTitle)
    if episode <> "" then episode = chr(34) + episode + chr(34)
    number = asText(show.episode)
    if number <> "" and episode <> "" then number = "(" + number + ")"
    episode = joinParts([episode, number], " ")
    if episode <> "" then episode = episode + "."
    text = joinParts([episode, show.desc], " ")
    if text = "" then text = show.title
    return text
end function

function firstOf(items as object, count as integer) as object
    out = []
    for each item in items
        if out.count() < count then out.push(item)
    end for
    return out
end function

' --- Remembered channels: [{ key, title }] ---

function readList(name as string) as object
    if m.registry.exists(name)
        list = ParseJson(m.registry.read(name))
        if type(list) = "roArray" then return list
    end if
    return []
end function

sub writeList(name as string, list as object)
    m.registry.write(name, FormatJson(list))
    m.registry.flush()
end sub

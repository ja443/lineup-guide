' The whole library: letters on the left, posters on the right.

sub init()
    m.COLS = 5
    m.colors = uiColors()
    m.clock = uiBrand(m.top)
    guideTab = uiLabel(m.top, 330, 28, 0, 52, 40, m.colors.dim)
    guideTab.text = "Guide"
    searchTab = uiLabel(m.top, 480, 28, 0, 52, 40, m.colors.white)
    searchTab.text = "Search"
    m.tabLine = uiRect(m.top, 480, 82, widthOf(searchTab), 5, m.colors.ring)
    m.count = uiLabel(m.top, 1372, 34, 500, 46, 20, m.colors.muted)
    m.count.horizAlign = "right"

    uiRect(m.top, 48, 116, 495, 76, m.colors.row)
    uiRect(m.top, 48, 192, 495, 4, m.colors.ring)
    m.queryLabel = uiLabel(m.top, 68, 116, 455, 76, 32, m.colors.white)

    m.pad = []
    letters = "abcdefghijklmnopqrstuvwxyz0123456789"
    for r = 0 to 5
        keys = []
        for c = 0 to 5
            letter = letters.mid(r * 6 + c, 1)
            keys.push({ label: ucase(letter), letter: letter })
        end for
        m.pad.push(keys)
    end for
    m.pad.push([{ label: "Space", letter: " " }, { label: "Delete" }, { label: "Clear" }])
    m.pad.push([{ label: "All", kind: "" }, { label: "Movies", kind: "Movie" }, { label: "TV Series", kind: "Series" }])
    for r = 0 to m.pad.count() - 1
        width = 495 / m.pad[r].count()
        for c = 0 to m.pad[r].count() - 1
            key = m.pad[r][c]
            key.box = uiRect(m.top, 48 + c * width, 216 + r * 78, width - 6, 72, m.colors.row)
            size = 30
            if m.pad[r].count() = 3 then size = 24
            label = uiLabel(key.box, 0, 0, width - 6, 72, size, m.colors.white)
            label.horizAlign = "center"
            label.text = key.label
            key.bar = uiRect(key.box, 0, 68, width - 6, 4, m.colors.ring)
            key.bar.visible = false
        end for
    end for

    m.message = uiText(m.top, 597, 130, 1200, 3, 26, m.colors.muted)
    m.ring = uiRect(m.top, 0, 0, 251, 370, m.colors.ring)
    m.inner = uiRect(m.top, 0, 0, 241, 360, m.colors.bg)
    m.tiles = []
    for i = 0 to 9
        m.tiles.push(newTile(597 + (i mod 5) * 260, 116 + (i \ 5) * 474))
    end for

    m.query = ""
    m.kind = ""
    m.area = "pad" ' tabs, pad or results
    m.r = 0
    m.c = 0
    m.index = 0
    m.topRow = 0
    m.items = []
    m.total = -1
    m.typing = m.top.createChild("Timer")
    m.typing.duration = 0.3
    m.typing.observeField("fire", "search")
end sub

function newTile(x as float, y as float) as object
    tile = { x: x, y: y, group: m.top.createChild("Group") }
    tile.group.translation = [x, y]
    uiRect(tile.group, 0, 0, 235, 354, m.colors.panel)
    tile.title = uiLabel(tile.group, 14, 200, 207, 140, 26, m.colors.white, true)
    tile.title.wrap = true
    tile.title.vertAlign = "bottom"
    tile.poster = uiPoster(tile.group, 0, 0, 235, 354, "scaleToZoom")
    tile.name = uiLabel(tile.group, 0, 366, 235, 34, 23, m.colors.white)
    tile.year = uiLabel(tile.group, 0, 398, 235, 30, 20, m.colors.muted)
    return tile
end function

sub start()
    draw()
    search()
end sub

sub tick()
    uiTick(m.clock)
end sub

' --- Results ---

function searchPath(offset as integer) as string
    return "/api/search?q=" + m.query.EncodeUriComponent() + "&kind=" + m.kind + "&offset=" + offset.toStr()
end function

sub search()
    apiCancel("onMore")
    apiGet(searchPath(0), "onResults")
end sub

sub onResults(event as object)
    response = event.getData()
    if not response.ok or response.data = invalid
        m.message.text = "Couldn't search: " + response.error
        return
    end if
    m.items = response.data.items
    m.total = response.data.total
    m.index = 0
    m.topRow = 0
    if m.items.count() = 0 and m.area = "results" then m.area = "pad"
    m.message.text = ""
    if not response.data.jellyfin
        m.message.text = "Jellyfin isn't set up. Add JELLYFIN_URL and JELLYFIN_API_KEY on the server."
    else if m.total = 0
        m.message.text = "Nothing in your library matches “" + m.query.trim() + "”."
    end if
    draw()
end sub

' Loads more before the selection reaches the end.
sub loadMore()
    if m.items.count() >= m.total or m.index < m.items.count() - m.COLS * 4 or m.loadingMore = true then return
    m.loadingMore = true
    apiGet(searchPath(m.items.count()), "onMore", { tag: m.query + "|" + m.kind })
end sub

sub onMore(event as object)
    m.loadingMore = false
    response = event.getData()
    if not response.ok or response.data = invalid or response.tag <> m.query + "|" + m.kind then return
    m.items.append(response.data.items)
    draw()
end sub

sub changed()
    m.loadingMore = false
    apiCancel("onMore")
    m.typing.control = "stop"
    m.typing.control = "start"
end sub

' --- Keys ---

function handleKey(key as string) as boolean
    if key = "back"
        m.top.action = { do: "back" }
        return true
    end if
    if m.area = "tabs"
        if key = "left"
            m.top.action = { do: "back" }
            return true
        else if key = "down" or key = "OK"
            m.area = "pad"
        end if
    else if m.area = "pad"
        handlePadKey(key)
    else if key = "OK" or key = "play"
        m.top.action = { do: "openItem", id: m.items[m.index].id }
        return true
    else
        handleResultsKey(key)
    end if
    draw()
    return true
end function

sub handlePadKey(key as string)
    if key = "up"
        if m.r = 0
            m.area = "tabs"
        else
            goToRow(m.r - 1)
        end if
    else if key = "down"
        if m.r < m.pad.count() - 1 then goToRow(m.r + 1)
    else if key = "left"
        if m.c > 0 then m.c = m.c - 1
    else if key = "right"
        if m.c < m.pad[m.r].count() - 1
            m.c = m.c + 1
        else if m.items.count() > 0
            m.area = "results"
        end if
    else if key = "replay"
        press({ label: "Delete" })
    else if key = "OK"
        press(m.pad[m.r][m.c])
    end if
end sub

' The bottom rows have wider keys, so go to the one below or above.
sub goToRow(r as integer)
    m.c = (m.c * m.pad[r].count()) \ m.pad[m.r].count()
    m.r = r
end sub

sub press(key as object)
    before = m.query + "|" + m.kind
    if key.kind <> invalid
        m.kind = key.kind
    else if key.label = "Delete"
        m.query = m.query.left(maxZero(m.query.len() - 1))
    else if key.label = "Clear"
        m.query = ""
    else if key.letter <> " " or (m.query <> "" and m.query.right(1) <> " ")
        m.query = m.query + key.letter
    end if
    if m.query + "|" + m.kind <> before then changed()
end sub

function maxZero(n as integer) as integer
    if n < 0 then return 0
    return n
end function

sub handleResultsKey(key as string)
    last = m.items.count() - 1
    if key = "left"
        if m.index mod m.COLS = 0
            m.area = "pad"
        else
            m.index = m.index - 1
        end if
    else if key = "right"
        m.index = clampInt(m.index + 1, 0, last)
    else if key = "up"
        if m.index < m.COLS
            m.area = "tabs"
        else
            m.index = m.index - m.COLS
        end if
    else if key = "down"
        m.index = clampInt(m.index + m.COLS, 0, last)
    else if key = "rewind"
        m.index = clampInt(m.index - m.COLS * 2, 0, last)
    else if key = "fastforward"
        m.index = clampInt(m.index + m.COLS * 2, 0, last)
    end if
    loadMore()
end sub

' --- Drawing ---

sub draw()
    m.tabLine.visible = m.area = "tabs"
    if m.query = ""
        m.queryLabel.text = "Search titles"
        m.queryLabel.color = m.colors.muted
    else
        m.queryLabel.text = m.query
        m.queryLabel.color = m.colors.white
    end if
    for r = 0 to m.pad.count() - 1
        for c = 0 to m.pad[r].count() - 1
            key = m.pad[r][c]
            color = m.colors.row
            if m.area = "pad" and r = m.r and c = m.c then color = m.colors.focus
            key.box.color = color
            key.bar.visible = key.kind <> invalid and key.kind = m.kind
        end for
    end for

    m.count.text = ""
    if m.total >= 0
        text = " titles"
        if m.total = 1 then text = " title"
        if m.query = "" and m.kind = "" then text = text + " in your library"
        m.count.text = m.total.toStr() + text
    end if

    row = m.index \ m.COLS
    if row < m.topRow then m.topRow = row
    if row > m.topRow + 1 then m.topRow = row - 1
    m.ring.visible = false
    m.inner.visible = false
    for t = 0 to m.tiles.count() - 1
        i = m.topRow * m.COLS + t
        tile = m.tiles[t]
        item = m.items[i]
        tile.group.visible = item <> invalid
        if item <> invalid
            tile.title.text = item.name
            tile.name.text = item.name
            tile.year.text = joinParts([item.year, item.kind], " · ")
            uri = ""
            if item.hasPoster then uri = posterUrl(item.id, 400)
            if tile.poster.uri <> uri then tile.poster.uri = uri
            if m.area = "results" and i = m.index
                m.ring.visible = true
                m.inner.visible = true
                m.ring.translation = [tile.x - 8, tile.y - 8]
                m.inner.translation = [tile.x - 3, tile.y - 3]
            end if
        end if
    end for
end sub

' A channel's movies and series: the first one large, the others in a grid of three across.

sub init()
    m.colors = uiColors()
    m.top.preview = { x: 48, y: 100, w: 375, h: 211 }
    m.clock = uiBrand(m.top)
    m.filters = [
        { id: "all", label: "All titles" }, { id: "movies", label: "Movies" }, { id: "series", label: "TV Series" },
        { id: "week", label: "Airing this week" }, { id: "new", label: "Recently added" }
    ]
    m.menu = []
    for i = 0 to m.filters.count() - 1
        y = 340 + i * 54
        entry = { bar: uiRect(m.top, 48, y, 5, 50, m.colors.ring), label: uiLabel(m.top, 48, y, 370, 50, 28, m.colors.dim) }
        entry.label.text = m.filters[i].label
        m.menu.push(entry)
    end for

    uiLabel(m.top, 471, 30, 0, 54, 42, m.colors.white).text = "On Demand"
    m.channelName = uiLabel(m.top, 720, 34, 600, 50, 28, m.colors.soft)
    m.count = uiLabel(m.top, 1372, 34, 500, 50, 20, m.colors.muted)
    m.count.horizAlign = "right"
    m.message = uiText(m.top, 471, 130, 1300, 4, 26, m.colors.muted)
    m.message.text = "Loading"

    ' Behind the tiles, so it shows as a border around one.
    m.ring = uiRect(m.top, 0, 0, 10, 10, m.colors.ring)
    m.inner = uiRect(m.top, 0, 0, 10, 10, m.colors.bg)
    m.tiles = [newTile(471, 104, 434, 806)]
    for i = 0 to 5
        m.tiles.push(newTile(929 + (i mod 3) * 322, 104 + (i \ 3) * 415, 298, 391))
    end for

    m.line = uiRect(m.top, 471, 936, 1401, 2, m.colors.line)
    m.name = uiLabel(m.top, 471, 950, 1200, 44, 30, m.colors.white, true)
    m.about = uiLabel(m.top, 471, 992, 1200, 36, 22, m.colors.muted)
    m.button = uiRect(m.top, 1692, 956, 180, 64, m.colors.focus)
    detailsLabel = uiLabel(m.button, 0, 0, 180, 64, 24, m.colors.white, true)
    detailsLabel.horizAlign = "center"
    detailsLabel.text = "Details"

    m.data = invalid
    m.items = []
    m.filter = 0
    m.index = 0
    m.topRow = 0
    m.inMenu = false
    draw()
end sub

function newTile(x as float, y as float, w as float, h as float) as object
    tile = { x: x, y: y, w: w, h: h }
    tile.box = uiRect(m.top, x, y, w, h, m.colors.panel)
    tile.title = uiLabel(tile.box, 20, h - 160, w - 40, 140, 28, m.colors.white, true)
    tile.title.wrap = true
    tile.title.vertAlign = "bottom"
    tile.poster = uiPoster(tile.box, 0, 0, w, h, "scaleToZoom")
    tile.ribbon = uiRect(tile.box, 0, h - 34, 10, 34, m.colors.red)
    tile.ribbonText = uiLabel(tile.ribbon, 12, 0, 0, 34, 18, m.colors.white, true)
    return tile
end function

sub start()
    apiGet("/api/channels/" + m.top.args.key.EncodeUriComponent() + "/ondemand", "onItems", { shape: "ondemand" })
end sub

sub tick()
    uiTick(m.clock)
end sub

sub onItems(event as object)
    response = event.getData()
    if not response.ok or response.data = invalid
        m.message.text = "Couldn't load On Demand: " + response.error
        return
    end if
    m.data = response.data
    m.channelName.text = joinParts([m.data.channel.number, m.data.channel.name], " ")
    m.count.text = m.data.items.count().toStr() + iif(m.data.items.count() = 1, " title", " titles") + " from your library"
    setFilter(0)
    draw()
end sub

sub setFilter(filter as integer)
    m.filter = filter
    m.index = 0
    m.topRow = 0
    m.items = []
    if m.data = invalid then return
    id = m.filters[filter].id
    for each item in m.data.items
        if id = "all" or (id = "movies" and item.kind = "Movie") or (id = "series" and item.kind = "Series") or (id = "week" and item.nextAiring <> invalid) or (id = "new" and item.isNew) then m.items.push(item)
    end for
    m.message.text = ""
    if not m.data.jellyfin
        m.message.text = "Jellyfin isn't set up. Add JELLYFIN_URL and JELLYFIN_API_KEY on the server."
    else if m.items.count() = 0
        name = m.data.channel.name
        m.message.text = "Nothing from " + name + " in this view. To add titles, name a Jellyfin collection “" + name + "” or tag them channel:" + name + "."
    end if
end sub

function handleKey(key as string) as boolean
    if key = "back"
        m.top.action = { do: "back" }
        return true
    end if
    last = m.items.count() - 1
    if m.inMenu
        if key = "up" and m.filter > 0
            setFilter(m.filter - 1)
        else if key = "down" and m.filter < m.filters.count() - 1
            setFilter(m.filter + 1)
        else if (key = "right" or key = "OK") and last >= 0
            m.inMenu = false
        end if
    else if key = "left"
        if m.index = 0
            m.inMenu = true
        else if (m.index - 1) mod 3 = 0
            m.index = 0 ' the large one
        else
            m.index = m.index - 1
        end if
    else if key = "right"
        if m.index = 0
            m.index = clampInt(1 + m.topRow * 3, 0, last)
        else if m.index mod 3 <> 0 and m.index < last
            m.index = m.index + 1
        end if
    else if key = "up"
        if m.index > 3 then m.index = m.index - 3
    else if key = "down"
        moveDown(3)
    else if key = "rewind"
        if m.index > 0
            while m.index > 3 and m.topRow > 0 and m.index > 1 + (m.topRow - 1) * 3
                m.index = m.index - 3
            end while
        end if
    else if key = "fastforward"
        moveDown(6)
    else if key = "OK" or key = "play"
        if m.index <= last then m.top.action = { do: "openItem", id: m.items[m.index].id }
        return true
    else
        return false
    end if
    draw()
    return true
end function

sub moveDown(by as integer)
    last = m.items.count() - 1
    if m.index = 0 or last < 1 then return
    if (last - 1) \ 3 > (m.index - 1) \ 3 then m.index = clampInt(m.index + by, 0, last)
end sub

sub draw()
    for i = 0 to m.menu.count() - 1
        entry = m.menu[i]
        focused = m.inMenu and i = m.filter
        entry.bar.visible = focused
        entry.label.translation = [48 + iif(focused, 18, 0), entry.label.translation[1]]
        entry.label.color = iif(i = m.filter, m.colors.white, m.colors.dim)
    end for

    row = maxRow(m.index)
    if m.index > 0
        if row < m.topRow then m.topRow = row
        if row > m.topRow + 1 then m.topRow = row - 1
    end if
    m.ring.visible = false
    m.inner.visible = false
    for t = 0 to m.tiles.count() - 1
        i = 0
        if t > 0 then i = m.topRow * 3 + t
        drawTile(m.tiles[t], i)
    end for

    selected = m.items[m.index]
    for each node in [m.line, m.name, m.about, m.button]
        node.visible = selected <> invalid
    end for
    if selected = invalid then return
    m.name.text = selected.name
    minutes = invalid : seasons = invalid : airs = invalid
    if selected.runtimeMin <> invalid then minutes = selected.runtimeMin.toStr() + "m"
    if selected.kind = "Series" and selected.childCount <> invalid and selected.childCount > 0
        seasons = selected.childCount.toStr() + iif(selected.childCount = 1, " season", " seasons")
    end if
    if selected.nextAiring <> invalid
        airs = airingLabel(selected.nextAiring)
        if airs <> "On now" then airs = "Next airs " + airs
    end if
    m.about.text = joinParts([selected.kind, selected.year, selected.rating, minutes, seasons, airs], " · ")
end sub

function maxRow(index as integer) as integer
    if index = 0 then return 0
    return (index - 1) \ 3
end function

function iif(condition as boolean, yes as dynamic, no as dynamic) as dynamic
    if condition then return yes
    return no
end function

sub drawTile(tile as object, i as integer)
    item = m.items[i]
    tile.box.visible = item <> invalid
    if item = invalid then return
    if i = m.index and not m.inMenu
        place(m.ring, tile, 8)
        place(m.inner, tile, 3)
    end if
    tile.title.text = item.name
    uri = ""
    if item.hasPoster then uri = posterUrl(item.id, iif(i = 0, 900, 480))
    if tile.poster.uri <> uri then tile.poster.uri = uri

    ribbon = ""
    if item.nextAiring <> invalid
        ribbon = airingLabel(item.nextAiring)
        if ribbon <> "On now" then ribbon = "On " + ribbon
        tile.ribbon.color = m.colors.red
    else if item.isNew
        ribbon = "New"
        tile.ribbon.color = m.colors.focus
    end if
    tile.ribbon.visible = ribbon <> ""
    if ribbon <> ""
        tile.ribbonText.text = ucase(ribbon)
        width = widthOf(tile.ribbonText) + 24
        tile.ribbon.width = width
        tile.ribbon.translation = [tile.w - width, tile.h - 34]
    end if
end sub

sub place(node as object, tile as object, edge as integer)
    node.visible = true
    node.translation = [tile.x - edge, tile.y - edge]
    node.width = tile.w + edge * 2
    node.height = tile.h + edge * 2
end sub

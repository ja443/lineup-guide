' The grid: channels down the side, 90 minutes of shows across, and what is selected at the top.

sub init()
    m.WINDOW = 5400 ' seconds on screen
    m.ROWS = 8
    m.GRID_X = 348
    m.GRID_W = 1524
    m.GRID_Y = 432
    m.ROW_H = 74
    m.ROW_STEP = 78

    m.colors = uiColors()
    m.top.preview = { x: 48, y: 100, w: 432, h: 243 }
    m.clock = uiBrand(m.top)

    m.switch = m.top.createChild("Group")
    m.tabs = m.top.createChild("Group")
    m.guideTab = uiLabel(m.tabs, 0, 28, 0, 52, 40, m.colors.white)
    m.guideTab.text = "Guide"
    m.tabLine = uiRect(m.tabs, 0, 82, widthOf(m.guideTab), 5, m.colors.ring)
    uiLabel(m.tabs, 150, 28, 0, 52, 40, m.colors.dim).text = "Search"
    m.hint = uiLabel(m.top, 1172, 34, 700, 46, 20, m.colors.muted)
    m.hint.horizAlign = "right"

    m.infoTitle = uiLabel(m.top, 510, 98, 1362, 54, 40, m.colors.white, true)
    m.infoLine1 = uiLabel(m.top, 510, 156, 1362, 34, 24, m.colors.soft)
    m.infoLine2 = uiLabel(m.top, 510, 192, 1362, 34, 24, m.colors.soft)
    m.infoText = uiText(m.top, 510, 236, 1250, 3, 22, m.colors.muted)

    m.day = uiLabel(m.top, 48, 366, 290, 50, 30, m.colors.white, true)
    m.slots = []
    for i = 0 to 2
        m.slots.push(uiLabel(m.top, m.GRID_X + i * m.GRID_W / 3, 366, 300, 50, 30, m.colors.text))
    end for
    uiRect(m.top, 48, 422, 1824, 2, m.colors.line)
    m.nowLine = uiRect(m.top, 0, 406, 5, 18, m.colors.white)

    m.rowNodes = []
    for i = 0 to m.ROWS - 1
        m.rowNodes.push(newRow(i))
    end for

    m.focusByList = {}
    m.data = invalid
    m.row = 0
    m.time = invalid ' the moment under the focus, or invalid for the logo column
    m.area = "grid" ' grid, tabs or lists
    m.listFocus = 0
    m.windowStart = floorHalfHour(nowSeconds())
end sub

function newRow(i as integer) as object
    y = m.GRID_Y + i * m.ROW_STEP
    row = { cells: [], used: 0 }
    row.group = m.top.createChild("Group")
    row.group.translation = [0, y]
    row.group.visible = false
    row.box = uiRect(row.group, 48, 0, 296, m.ROW_H, m.colors.row)
    row.number = uiLabel(row.group, 54, 0, 66, m.ROW_H, 24, m.colors.muted)
    row.number.horizAlign = "right"
    row.logo = uiPoster(row.group, 140, 11, 186, m.ROW_H - 22, "scaleToFit")
    row.logo.id = "logo" + i.toStr()
    row.logo.observeField("loadStatus", "onLogo")
    row.name = uiLabel(row.group, 140, 0, 196, m.ROW_H, 22, m.colors.white, true)
    return row
end function

sub start()
    m.lists = m.top.args.lists
    m.list = m.lists[0]
    m.top.observeField("args", "onArgs")
    drawSwitch()
    onArgs()
end sub

' MainScene changes args when a channel in the other list is tuned.
sub onArgs()
    if m.list.id <> m.top.args.listId or m.data = invalid then openList(m.top.args.listId)
end sub

sub openList(id as string)
    if m.data <> invalid then m.focusByList[m.list.id] = { row: m.row, time: m.time }
    for each list in m.lists
        if list.id = id then m.list = list
    end for
    focus = m.focusByList[m.list.id]
    if focus = invalid then focus = { row: 0, time: invalid }
    m.row = focus.row
    m.time = focus.time
    m.data = invalid
    m.windowStart = floorHalfHour(nowSeconds())
    if m.time <> invalid then m.time = nowSeconds()
    drawSwitch()
    draw()
    load()
end sub

sub load()
    query = "/api/guide?list=" + m.list.id + "&start=" + m.windowStart.toStr() + "000&hours=6"
    m.error = invalid
    apiGet(query, "onGuide", { shape: "guide", timeout: 60, tag: m.windowStart.toStr() })
end sub

sub onGuide(event as object)
    response = event.getData()
    if response.ok and response.data <> invalid
        m.data = response.data
        m.row = clampInt(m.row, 0, maxOf(m.data.channels.count() - 1, 0))
        tuneFirst()
    else
        m.error = response.error
    end if
    draw()
end sub

' The corner plays the last channel watched. Before there is one, the first channel.
sub tuneFirst()
    if m.data.channels.count() = 0 then return
    tuned = m.top.args.tuned[m.list.id]
    if tuned <> invalid
        for each channel in m.data.channels
            if channel.key = tuned.key then return
        end for
    end if
    first = m.data.channels[0]
    m.top.action = { do: "tune", key: first.key, badge: badgeOf(first) }
end sub

function badgeOf(channel as object) as string
    return joinParts([channel.number, channel.name], " ")
end function

function maxOf(a as dynamic, b as dynamic) as dynamic
    if a > b then return a
    return b
end function

sub tick()
    uiTick(m.clock)
    ' Follow the clock, so a guide left open doesn't keep showing what has ended.
    current = floorHalfHour(nowSeconds())
    if m.windowStart < current
        m.windowStart = current
        if m.time <> invalid and m.time < current then m.time = nowSeconds()
        loadIfNeeded()
    else if m.error <> invalid
        load()
    end if
    draw()
end sub

sub loadIfNeeded()
    if m.data = invalid then return
    if m.windowStart < m.data.start or m.windowStart + m.WINDOW > m.data.end then load()
end sub

' --- Keys ---

function handleKey(key as string) as boolean
    if m.area <> "grid" then return handleTopKey(key)
    if key = "up" and m.row = 0
        m.area = "tabs"
    else if key = "up"
        moveRow(-1)
    else if key = "down"
        moveRow(1)
    else if key = "rewind"
        moveRow(-m.ROWS)
    else if key = "fastforward"
        moveRow(m.ROWS)
    else if key = "left"
        moveLeft()
    else if key = "right"
        moveRight()
    else if key = "OK" or key = "play"
        choose()
        return true
    else
        return false
    end if
    draw()
    return true
end function

function handleTopKey(key as string) as boolean
    if key = "down" or key = "back"
        m.area = "grid"
    else if key = "left"
        if m.area = "tabs" and m.lists.count() > 1
            m.area = "lists"
            m.listFocus = m.lists.count() - 1
        else if m.area = "lists" and m.listFocus > 0
            m.listFocus = m.listFocus - 1
        end if
    else if key = "right"
        if m.area = "tabs"
            m.top.action = { do: "search" }
        else if m.listFocus < m.lists.count() - 1
            m.listFocus = m.listFocus + 1
        else
            m.area = "tabs"
        end if
    else if key = "OK"
        if m.area = "lists" and m.lists[m.listFocus].id <> m.list.id
            m.area = "grid"
            id = m.lists[m.listFocus].id
            m.top.action = { do: "list", id: id }
            openList(id)
        end if
        m.area = "grid"
    end if
    drawSwitch()
    draw()
    return true
end function

sub moveRow(by as integer)
    if m.data = invalid then return
    m.row = clampInt(m.row + by, 0, maxOf(m.data.channels.count() - 1, 0))
end sub

sub moveRight()
    channel = focusedChannel()
    if channel = invalid then return
    if m.time = invalid
        m.time = maxOf(nowSeconds(), m.windowStart)
        return
    end if
    show = showAt(channel, m.time)
    after = m.time + 1800
    if show <> invalid then after = show.stop
    if after >= m.windowStart + m.WINDOW
        m.windowStart = m.windowStart + 1800
        loadIfNeeded()
    end if
    ' A show longer than the window scrolls by half hours until its end is on screen.
    if after >= m.windowStart + m.WINDOW then after = maxOf(m.time, m.windowStart)
    m.time = maxOf(after, m.windowStart)
end sub

sub moveLeft()
    channel = focusedChannel()
    if channel = invalid or m.time = invalid then return
    show = showAt(channel, m.time)
    before = m.time - 1800
    if show <> invalid then before = show.start - 1
    current = floorHalfHour(nowSeconds())
    if before < m.windowStart
        if m.windowStart > current
            m.windowStart = m.windowStart - 1800
            m.time = m.windowStart
            loadIfNeeded()
        else
            m.time = invalid
        end if
        return
    end if
    previous = showAt(channel, before)
    if previous <> invalid then before = previous.start
    m.time = maxOf(before, m.windowStart)
end sub

' A logo opens the channel's On Demand page, or plays the channel when its list has none.
sub choose()
    channel = focusedChannel()
    if channel = invalid then return
    show = focusedShow(channel)
    if m.time = invalid and m.list.onDemand
        m.top.action = { do: "openChannel", key: channel.key }
    else if m.time <> invalid and show <> invalid and show.itemId <> invalid and show.start > nowSeconds()
        m.top.action = { do: "openItem", id: show.itemId } ' not on yet
    else
        m.top.action = { do: "watchLive", key: channel.key, title: badgeOf(channel) }
    end if
end sub

function focusedChannel() as object
    if m.data = invalid then return invalid
    return m.data.channels[m.row]
end function

function focusedShow(channel as object) as object
    if m.time = invalid then return showAt(channel, maxOf(nowSeconds(), m.windowStart))
    return showAt(channel, m.time)
end function

function showAt(channel as object, t as integer) as object
    for each show in channel.programmes
        if show.start <= t and show.stop > t then return show
    end for
    return invalid
end function

' --- Drawing ---

sub drawSwitch()
    m.switch.removeChildrenIndex(m.switch.getChildCount(), 0)
    x = 330
    if m.lists.count() > 1
        back = uiRect(m.switch, x, 30, 10, 54, m.colors.row)
        x = x + 5
        for i = 0 to m.lists.count() - 1
            list = m.lists[i]
            frame = uiRect(m.switch, x, 35, 10, 44, m.colors.clear)
            label = uiLabel(m.switch, x + 21, 35, 0, 44, 23, m.colors.dim, true)
            label.text = list.name
            frame.width = widthOf(label) + 42
            if m.area = "lists" and i = m.listFocus
                frame.color = m.colors.focus
                label.color = m.colors.white
            else if list.id = m.list.id
                frame.color = m.colors.line
                label.color = m.colors.white
            end if
            x = x + frame.width
        end for
        back.width = x + 5 - 330
        x = x + 50
    end if
    m.tabs.translation = [x, 0]
end sub

sub draw()
    m.tabLine.visible = m.area = "tabs"
    drawInfo()
    m.day.text = dayLabel(m.windowStart)
    for i = 0 to 2
        m.slots[i].text = clockLabel(m.windowStart + i * 1800)
    end for
    now = nowSeconds()
    m.nowLine.visible = now >= m.windowStart and now < m.windowStart + m.WINDOW
    m.nowLine.translation = [xOf(now), 406]

    count = 0
    if m.data <> invalid then count = m.data.channels.count()
    firstRow = maxOf(0, minOf(m.row - 3, count - m.ROWS))
    for i = 0 to m.ROWS - 1
        r = firstRow + i
        m.rowNodes[i].group.visible = r < count
        if r < count then drawRow(m.rowNodes[i], m.data.channels[r], r)
    end for
end sub

function minOf(a as dynamic, b as dynamic) as dynamic
    if a < b then return a
    return b
end function

function xOf(t as integer) as float
    return m.GRID_X + (t - m.windowStart) * m.GRID_W / m.WINDOW
end function

sub drawInfo()
    channel = focusedChannel()
    line1 = "" : line2 = "" : text = ""
    if channel = invalid
        title = "Loading guide"
        if m.error <> invalid
            title = "Couldn't load the guide"
            line1 = m.error
        else if m.data <> invalid
            title = "No channels from " + m.list.name
            line1 = "Check its address in docker-compose.yml."
        end if
    else
        show = focusedShow(channel)
        if show <> invalid
            title = show.title
            line1 = joinParts([show.episode, show.subTitle], " · ")
            line2 = joinParts([clockLabel(show.start) + " – " + clockLabel(show.stop), badgeOf(channel), show.rating], "  |  ")
            text = asText(show.desc)
        else
            title = channel.name
            if m.time <> invalid then line1 = "No listing for this time"
        end if
    end if
    m.infoTitle.text = title
    m.infoLine1.text = line1
    m.infoLine2.text = line2
    m.infoText.text = text

    hint = "Up from the top for Search"
    if m.lists.count() > 1 then hint = "Up from the top for lists and Search"
    if m.time = invalid and m.area = "grid"
        if m.list.onDemand
            hint = "OK for On Demand · " + hint
        else
            hint = "OK to watch · " + hint
        end if
    end if
    m.hint.text = hint
end sub

sub drawRow(row as object, channel as object, r as integer)
    focused = m.area = "grid" and r = m.row
    row.box.color = m.colors.row
    if focused and m.time = invalid then row.box.color = m.colors.focus
    row.number.text = asText(channel.number)
    logo = asText(channel.logo)
    row.name.text = channel.name
    if row.logo.uri <> logo then row.logo.uri = logo
    showLogo(row)

    background = m.colors.row
    if r mod 2 = 1 then background = m.colors.rowAlt
    used = 0
    for each show in channel.programmes
        if show.stop > m.windowStart and show.start < m.windowStart + m.WINDOW
            title = show.title
            if show.start < m.windowStart then title = "‹ " + title
            color = background
            if focused and m.time <> invalid and show.start <= m.time and show.stop > m.time then color = m.colors.focus
            drawCell(row, used, xOf(maxOf(show.start, m.windowStart)), xOf(minOf(show.stop, m.windowStart + m.WINDOW)), title, color, show.stop > m.windowStart + m.WINDOW)
            used = used + 1
        end if
    end for
    if used = 0
        color = background
        if focused and m.time <> invalid then color = m.colors.focus
        drawCell(row, 0, m.GRID_X, m.GRID_X + m.GRID_W, channel.name, color, false)
        used = 1
    end if
    for i = used to row.cells.count() - 1
        row.cells[i].box.visible = false
    end for
end sub

sub drawCell(row as object, i as integer, left as float, right as float, title as string, color as string, more as boolean)
    if i >= row.cells.count()
        cell = { box: uiRect(row.group, 0, 0, 10, m.ROW_H, color) }
        cell.title = uiLabel(cell.box, 18, 0, 10, m.ROW_H, 25, m.colors.text)
        cell.more = uiLabel(cell.box, 0, 0, 20, m.ROW_H, 25, m.colors.text)
        cell.more.text = "›"
        row.cells.push(cell)
    end if
    cell = row.cells[i]
    width = maxOf(right - left - 4, 1)
    cell.box.visible = true
    cell.box.translation = [left, 0]
    cell.box.width = width
    cell.box.color = color
    room = width - 30
    if more then room = room - 24
    ' A width of 0 would mean no limit.
    cell.title.visible = room > 20
    cell.title.width = maxOf(room, 1)
    cell.title.text = title
    cell.more.visible = more and width > 40
    cell.more.translation = [width - 26, 0]
end sub

sub onLogo(event as object)
    showLogo(m.rowNodes[event.getNode().mid(4).toInt()])
end sub

' The channel's name stands in for a logo that is missing or won't load.
sub showLogo(row as object)
    ready = row.logo.uri <> "" and row.logo.loadStatus = "ready"
    row.logo.visible = ready
    row.name.visible = not ready
end sub

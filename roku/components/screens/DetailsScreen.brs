' One movie, series or episode: play it, or look through its episodes, showings and cast.

sub init()
    m.colors = uiColors()
    m.top.preview = { x: 48, y: 100, w: 375, h: 211 }
    m.clock = uiBrand(m.top)
    m.menu = m.top.createChild("Group")

    m.heading = uiLabel(m.top, 471, 34, 1401, 76, 60, m.colors.white)
    m.line1 = uiLabel(m.top, 471, 116, 1401, 38, 28, m.colors.muted)
    m.line2 = uiLabel(m.top, 471, 156, 1401, 38, 28, m.colors.muted)
    m.message = uiText(m.top, 471, 250, 1300, 4, 26, m.colors.muted)
    m.message.text = "Loading"
    m.body = m.top.createChild("Group")
    m.body.translation = [0, 236]

    m.item = invalid
    m.episodes = invalid
    m.sections = []
    m.section = "watch"
    m.row = 0
    m.inList = false
    m.firstEntry = 0
end sub

sub start()
    apiGet("/api/items/" + m.top.args.id.EncodeUriComponent(), "onDetails", { shape: "details" })
end sub

sub tick()
    uiTick(m.clock)
end sub

sub onDetails(event as object)
    response = event.getData()
    if not response.ok or response.data = invalid
        m.message.text = "Couldn't load this title: " + response.error
        return
    end if
    m.item = response.data
    if m.item.kind = "Series"
        m.sections.push({ id: "seasons", label: "All Seasons" })
        apiGet("/api/items/" + m.item.id.EncodeUriComponent() + "/episodes", "onEpisodes", { timeout: 40 })
    end if
    m.sections.push({ id: "watch", label: "Watch Now" })
    if m.item.showings.count() > 0 then m.sections.push({ id: "showings", label: "Showings" })
    if m.item.people.count() > 0 then m.sections.push({ id: "cast", label: "Cast & Crew" })

    m.heading.text = m.item.name
    kind = m.item.kind
    if kind = "Episode"
        if m.item.seriesName <> invalid then m.heading.text = m.item.seriesName
        m.line1.text = joinParts([episodeNumber(m.item), m.item.name], ", ")
    end if
    if kind = "Series" then kind = "TV Series"
    genres = [kind]
    for i = 0 to clampInt(m.item.genres.count(), 0, 3) - 1
        genres.push(m.item.genres[i])
    end for
    facts = joinParts([m.item.rating, joinParts(genres, ", ")], "  |  ")
    if m.item.kind = "Episode"
        m.line2.text = facts
    else
        m.line1.text = facts
    end if
    draw()
end sub

sub onEpisodes(event as object)
    response = event.getData()
    if response.ok and type(response.data) = "roArray"
        m.episodes = response.data
    else
        m.problem = "Couldn't load the episodes: " + response.error
    end if
    draw()
end sub

function episodeNumber(e as object) as string
    season = "" : episode = ""
    if e.season <> invalid then season = "S" + e.season.toStr()
    if e.episode <> invalid then episode = "E" + e.episode.toStr()
    return joinParts([season, episode], " ")
end function

' A series plays from its first episode; season 0 is specials.
function firstEpisode() as object
    if m.episodes = invalid or m.episodes.count() = 0 then return invalid
    for each e in m.episodes
        if e.season = invalid or e.season > 0 then return e
    end for
    return m.episodes[0]
end function

' --- Keys ---

function handleKey(key as string) as boolean
    if key = "back"
        if m.inList
            m.inList = false
            draw()
        else
            m.top.action = { do: "back" }
        end if
        return true
    end if
    if m.item = invalid then return true
    count = rowCount()
    if m.inList
        if key = "up"
            m.row = clampInt(m.row - 1, 0, count - 1)
        else if key = "down"
            m.row = clampInt(m.row + 1, 0, count - 1)
        else if key = "rewind"
            m.row = clampInt(m.row - 8, 0, count - 1)
        else if key = "fastforward"
            m.row = clampInt(m.row + 8, 0, count - 1)
        else if key = "left"
            m.inList = false
        else if key = "OK" or key = "play"
            chooseRow()
            return true
        end if
    else
        at = 0
        for i = 0 to m.sections.count() - 1
            if m.sections[i].id = m.section then at = i
        end for
        if key = "up" and at > 0
            openSection(m.sections[at - 1].id)
        else if key = "down" and at < m.sections.count() - 1
            openSection(m.sections[at + 1].id)
        else if key = "play" or (key = "OK" and m.section = "watch")
            play()
            return true
        else if (key = "right" or key = "OK") and count > 0
            m.inList = true
        end if
    end if
    draw()
    return true
end function

sub openSection(id as string)
    m.section = id
    m.row = 0
    m.firstEntry = 0
end sub

function rowCount() as integer
    if m.section = "seasons" and m.episodes <> invalid then return m.episodes.count()
    if m.section = "showings" then return m.item.showings.count()
    return 0
end function

sub chooseRow()
    if m.section = "seasons"
        m.top.action = { do: "openItem", id: m.episodes[m.row].id }
    else
        showing = m.item.showings[m.row]
        if showing.start <= nowSeconds() then m.top.action = { do: "watchLive", key: showing.key, title: joinParts([showing.number, showing.name], " ") }
    end if
end sub

sub play()
    target = m.item
    if m.item.kind = "Series" then target = firstEpisode()
    if target = invalid then return
    m.playTitle = m.item.name
    if m.item.kind = "Series" then m.playTitle = m.item.name + ": " + target.name
    if m.item.kind = "Episode" and m.item.seriesName <> invalid then m.playTitle = m.item.seriesName + ": " + m.item.name
    apiGet("/api/play/" + target.id.EncodeUriComponent(), "onPlayUrl")
end sub

sub onPlayUrl(event as object)
    response = event.getData()
    if response.ok and response.data <> invalid
        m.top.action = { do: "watchTitle", url: response.data.url, title: m.playTitle }
    else
        m.problem = "Couldn't play this title: " + response.error
        draw()
    end if
end sub

' --- Drawing ---

sub draw()
    m.menu.removeChildrenIndex(m.menu.getChildCount(), 0)
    for i = 0 to m.sections.count() - 1
        section = m.sections[i]
        y = 340 + i * 60
        label = uiLabel(m.menu, 48, y, 370, 50, 28, m.colors.dim)
        label.text = section.label
        if section.id = m.section
            label.color = m.colors.white
            if not m.inList then uiRect(m.menu, 48, y + 48, widthOf(label), 5, m.colors.ring)
        end if
    end for

    m.body.removeChildrenIndex(m.body.getChildCount(), 0)
    m.message.text = ""
    if m.item = invalid then return
    if m.section = "watch"
        drawWatch()
    else if m.section = "cast"
        drawCast()
    else if m.section = "seasons" and m.episodes = invalid
        m.message.text = "Loading episodes"
        if m.problem <> invalid then m.message.text = m.problem
    else if rowCount() = 0
        m.message.text = "No episodes in Jellyfin yet."
    else
        drawList()
    end if
end sub

sub drawWatch()
    x = 471
    if m.item.posterId <> invalid
        uiRect(m.body, x, 0, 315, 472, m.colors.panel)
        uiPoster(m.body, x, 0, 315, 472, "scaleToZoom").uri = posterUrl(m.item.posterId, 600)
        x = 834
    end if
    y = 0
    if m.item.premiered <> invalid
        label = "First Aired: "
        if m.item.kind = "Movie" then label = "Released: "
        y = bodyLine(x, y, label + premiereLabel(m.item.premiered))
    else if m.item.year <> invalid
        y = bodyLine(x, y, m.item.year.toStr())
    end if
    minutes = invalid : score = invalid
    if m.item.runtimeMin <> invalid then minutes = m.item.runtimeMin.toStr() + "m"
    if m.item.score <> invalid
        tenths = Int(m.item.score * 10 + 0.5)
        score = "★ " + (tenths \ 10).toStr() + "." + (tenths mod 10).toStr()
    end if
    facts = joinParts([minutes, m.item.studios[0], score, joinParts(m.item.badges, "  ")], "  |  ")
    if facts <> "" then y = bodyLine(x, y, facts)

    overview = asText(m.item.overview)
    if overview = "" then overview = "No description."
    text = uiText(m.body, x, y + 6, 1038, 10, 28, m.colors.soft)
    text.text = overview
    y = y + 6 + text.boundingRect().height + 24

    note = ""
    if m.problem <> invalid
        note = m.problem
    else if m.item.kind = "Series"
        first = firstEpisode()
        if first <> invalid then note = "Watch Now starts with " + joinParts([episodeNumber(first), first.name], ", ")
    end if
    if note <> "" then uiLabel(m.body, x, y, 1000, 34, 24, m.colors.muted).text = note
end sub

function bodyLine(x as float, y as float, text as string) as float
    uiLabel(m.body, x, y, 1000, 40, 28, m.colors.soft).text = text
    return y + 50
end function

' Episodes under season headings, or showings. Only the rows that fit are made.
sub drawList()
    entries = []
    focusedEntry = 0
    if m.section = "seasons"
        season = "none"
        for i = 0 to m.episodes.count() - 1
            e = m.episodes[i]
            this = asText(e.season)
            if this <> season
                label = "Season " + this
                if this = "" then label = "Episodes"
                if this = "0" then label = "Specials"
                entries.push({ heading: label })
                season = this
            end if
            if i = m.row then focusedEntry = entries.count()
            entries.push({ row: i, left: episodeNumber(e), text: e.name })
        end for
        leftWidth = 130
    else
        for i = 0 to m.item.showings.count() - 1
            s = m.item.showings[i]
            left = airingLabel(s.start)
            if s.start <= nowSeconds() then left = "On now until " + clockLabel(s.stop)
            if i = m.row then focusedEntry = i
            entries.push({ row: i, left: left, text: joinParts([joinParts([s.number, s.name], " "), s.list, s.subTitle], " · ") })
        end for
        leftWidth = 320
    end if

    FITS = 13
    top = focusedEntry
    if top > 0 and entries[top - 1].heading <> invalid then top = top - 1
    if top < m.firstEntry then m.firstEntry = top
    if focusedEntry > m.firstEntry + FITS - 1 then m.firstEntry = focusedEntry - FITS + 1
    for i = m.firstEntry to clampInt(m.firstEntry + FITS, 0, entries.count()) - 1
        entry = entries[i]
        y = (i - m.firstEntry) * 62
        if entry.heading <> invalid
            uiLabel(m.body, 471, y, 1401, 58, 26, m.colors.muted, true).text = entry.heading
        else
            focused = m.inList and entry.row = m.row
            frame = uiRect(m.body, 471, y, 1401, 58, m.colors.row)
            left = uiLabel(frame, 21, 0, leftWidth, 58, 26, m.colors.muted)
            left.text = entry.left
            uiLabel(frame, 21 + leftWidth, 0, 1401 - leftWidth - 42, 58, 26, m.colors.text).text = entry.text
            if focused
                frame.color = m.colors.focus
                left.color = m.colors.white
            end if
        end if
    end for
end sub

sub drawCast()
    for i = 0 to clampInt(m.item.people.count(), 0, 12) - 1
        person = m.item.people[i]
        x = 471 + (i mod 3) * 475
        y = (i \ 3) * 180
        uiRect(m.body, x, y, 112, 150, m.colors.panel)
        if person.hasPhoto
            uiPoster(m.body, x, y, 112, 150, "scaleToZoom").uri = posterUrl(person.id, 240)
        else
            initial = uiLabel(m.body, x, y, 112, 150, 40, m.colors.muted)
            initial.horizAlign = "center"
            initial.text = person.name.left(1)
        end if
        uiLabel(m.body, x + 132, y + 36, 310, 40, 27, m.colors.white, true).text = person.name
        uiLabel(m.body, x + 132, y + 76, 310, 34, 22, m.colors.muted).text = asText(person.role)
    end for
end sub

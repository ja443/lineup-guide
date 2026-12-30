' Holds the open screens, the one player they share, and what the app remembers.
' All remote keys arrive here, because the focus stays on the scene; the open screen decides what they do.

sub init()
    colors = uiColors()
    m.top.backgroundUri = ""
    m.top.backgroundColor = colors.bg

    m.registry = CreateObject("roRegistrySection", "lineup")
    m.global.addFields({ server: readSetting("server"), client: clientId() })

    m.screens = m.top.createChild("Group")
    m.player = m.top.createChild("Player")
    m.player.observeField("closed", "onPlayerClosed")
    m.player.observeField("switched", "onSwitched")
    m.player.observeField("moreInfo", "onMoreInfo")
    m.notice = m.top.createChild("Group")
    uiLabel(m.notice, 0, 420, 1920, 60, 40, colors.white, true).horizAlign = "center"
    m.noticeText = uiText(m.notice, 360, 500, 1200, 5, 28, colors.muted)
    m.noticeText.horizAlign = "center"

    m.stack = []
    m.lists = []
    m.tuned = readTuned()
    m.heldKey = ""

    m.repeat = m.top.createChild("Timer")
    m.repeat.repeat = false
    m.repeat.observeField("fire", "onRepeat")
    m.ticker = m.top.createChild("Timer")
    m.ticker.duration = 15
    m.ticker.repeat = true
    m.ticker.observeField("fire", "onTick")
    m.ticker.control = "start"

    m.top.setFocus(true)
    if m.global.server = ""
        showNotice("Lineup Guide", "Press OK to enter the address of your Lineup server.")
    else
        connect()
    end if
end sub

' --- The server ---

sub connect()
    showNotice("Lineup Guide", "Connecting to " + m.global.server)
    m.connecting = true
    apiGet("/api/lists", "onLists")
end sub

sub onLists(event as object)
    response = event.getData()
    m.connecting = false
    if not response.ok or type(response.data) <> "roArray" or response.data.count() = 0
        problem = response.error
        if response.ok then problem = "It answered, but not like a Lineup server. It may need an update."
        showNotice("Can't reach " + m.global.server, problem + chr(10) + "Press OK to try again, or * to change the address.")
        return
    end if
    m.lists = response.data
    writeSetting("server", m.global.server)
    m.notice.visible = false
    openScreen("GuideScreen", { lists: m.lists, listId: currentList(), tuned: m.tuned })
end sub

sub showNotice(title as string, text as string)
    closeAllScreens()
    m.notice.getChild(0).text = title
    m.noticeText.text = text
    m.notice.visible = true
end sub

sub askServer()
    stopRepeat()
    dialog = CreateObject("roSGNode", "StandardKeyboardDialog")
    dialog.title = "Lineup server"
    dialog.message = ["The address of the computer that runs Lineup, for example 192.168.1.20. The port is 8788 unless you add another one."]
    dialog.text = m.global.server.replace("http://", "")
    dialog.buttons = ["Connect", "Cancel"]
    dialog.observeField("buttonSelected", "onServerButton")
    dialog.observeField("wasClosed", "onDialogClosed")
    m.top.dialog = dialog
end sub

sub onServerButton(event as object)
    dialog = event.getRoSGNode()
    chosen = event.getData()
    address = parseServer(dialog.text)
    if chosen = 0 and address = ""
        dialog.message = ["That doesn't look like an address. Try something like 192.168.1.20"]
        return
    end if
    dialog.close = true
    if chosen = 0
        m.global.server = address
        connect()
    end if
end sub

sub onDialogClosed()
    m.top.setFocus(true)
end sub

' Turns what someone types with a remote into a base URL, or "" if it can't be one.
function parseServer(typed as string) as string
    match = CreateObject("roRegex", "^\s*(?:(https?)://)?([a-z0-9][a-z0-9.-]*)(:\d+)?(?:/.*)?\s*$", "i").match(typed)
    if match.count() < 3 or match[2] = "" then return ""
    scheme = "http"
    if match[1] <> invalid and match[1] <> "" then scheme = lcase(match[1])
    port = ""
    if match.count() > 3 and match[3] <> invalid then port = match[3]
    if port = "" and (match[1] = invalid or match[1] = "") then port = ":8788"
    return scheme + "://" + lcase(match[2]) + port
end function

' --- Screens ---

sub openScreen(name as string, args as object)
    if m.stack.count() > 0 then m.stack.peek().visible = false
    screen = m.screens.createChild(name)
    screen.args = args
    screen.observeField("action", "onAction")
    m.stack.push(screen)
    screen.callFunc("start")
    showLive()
end sub

sub closeScreen()
    if m.stack.count() < 2 then return
    old = m.stack.pop()
    old.unobserveField("action")
    m.screens.removeChild(old)
    m.stack.peek().visible = true
    m.stack.peek().callFunc("tick")
    showLive()
end sub

sub closeAllScreens()
    m.player.callFunc("hide")
    for each screen in m.stack
        screen.unobserveField("action")
        m.screens.removeChild(screen)
    end for
    m.stack = []
end sub

sub onAction(event as object)
    action = event.getData()
    name = action.do
    if name = "back"
        closeScreen()
    else if name = "openItem"
        openScreen("DetailsScreen", { id: action.id })
    else if name = "openChannel"
        openScreen("OnDemandScreen", { key: action.key })
    else if name = "search"
        openScreen("SearchScreen", {})
    else if name = "list"
        writeSetting("list", action.id)
    else if name = "tune"
        tune(action.key, action.badge)
        showLive()
    else if name = "watchLive"
        tune(action.key, action.title)
        stopRepeat()
        m.player.callFunc("watchLive", { key: action.key, title: action.title })
    else if name = "watchTitle"
        stopRepeat()
        m.player.callFunc("watchTitle", { url: action.url, title: action.title })
    end if
end sub

' --- The live channel, which plays in the corner of most screens ---

' Each list remembers its own channel. Tuning one in the other list also switches the guide to that list.
sub tune(key as string, title as string)
    id = key.left(key.instr(":"))
    m.tuned[id] = { key: key, title: title }
    writeSetting("tuned", FormatJson(m.tuned))
    writeSetting("list", id)
    if m.stack.count() > 0
        guide = m.stack[0]
        args = guide.args
        args.tuned = m.tuned
        args.listId = id
        guide.args = args
    end if
end sub

sub showLive()
    if m.player.fullScreen then return
    place = invalid
    if m.stack.count() > 0 then place = m.stack.peek().preview
    channel = m.tuned[currentList()]
    if place = invalid or channel = invalid
        m.player.callFunc("hide")
    else
        m.player.callFunc("showPreview", { key: channel.key, title: channel.title, place: place })
    end if
end sub

sub onPlayerClosed()
    m.top.setFocus(true)
    if m.stack.count() > 0 then m.stack.peek().callFunc("tick")
    showLive()
end sub

sub onSwitched(event as object)
    channel = event.getData()
    tune(channel.key, channel.title)
end sub

sub onMoreInfo(event as object)
    openScreen("DetailsScreen", { id: event.getData() })
end sub

function currentList() as string
    saved = readSetting("list")
    for each list in m.lists
        if list.id = saved then return saved
    end for
    if m.lists.count() > 0 then return m.lists[0].id
    return ""
end function

' --- Keys ---

function onKeyEvent(key as string, press as boolean) as boolean
    if not press
        if key = m.heldKey then stopRepeat()
        return true
    end if
    stopRepeat()
    handled = dispatchKey(key)
    if not handled and key = "back"
        m.player.callFunc("hide")
        return false ' leaves the app
    end if
    ' Roku reports a held key once, so scrolling through a long guide needs its own repeat.
    if CreateObject("roRegex", "^(up|down|left|right|rewind|fastforward)$", "").isMatch(key) and not m.player.fullScreen
        m.heldKey = key
        m.repeat.duration = 0.45
        m.repeat.control = "start"
    end if
    return true
end function

function dispatchKey(key as string) as boolean
    if m.player.fullScreen then return m.player.callFunc("handleKey", key)
    if m.stack.count() = 0
        if key = "OK" and m.global.server <> "" and m.connecting <> true
            connect()
            return true
        else if key = "OK" or key = "options"
            askServer()
            return true
        end if
        return false
    end if
    if key = "options" and m.stack.count() = 1
        askServer()
        return true
    end if
    return m.stack.peek().callFunc("handleKey", key)
end function

sub onRepeat()
    if m.heldKey = "" or m.player.fullScreen or m.stack.count() = 0 then return
    m.stack.peek().callFunc("handleKey", m.heldKey)
    if m.heldKey = "" then return
    m.repeat.duration = 0.12
    m.repeat.control = "start"
end sub

sub stopRepeat()
    m.heldKey = ""
    m.repeat.control = "stop"
end sub

sub onTick()
    if m.stack.count() > 0 and not m.player.fullScreen then m.stack.peek().callFunc("tick")
end sub

' --- What the app remembers ---

function readSetting(name as string) as string
    if m.registry.exists(name) then return m.registry.read(name)
    return ""
end function

sub writeSetting(name as string, value as string)
    if readSetting(name) = value then return
    m.registry.write(name, value)
    m.registry.flush()
end sub

function readTuned() as object
    saved = readSetting("tuned")
    if saved <> ""
        tuned = ParseJson(saved)
        if type(tuned) = "roAssociativeArray" then return tuned
    end if
    return {}
end function

' Lets the server tell this Roku from others, so it can close a channel when this one leaves it.
function clientId() as string
    id = readSetting("client")
    if id = ""
        id = "roku-" + CreateObject("roDeviceInfo").getRandomUUID()
        writeSetting("client", id)
    end if
    return id
end function

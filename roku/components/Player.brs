' The one video player: a live channel in the corner of a screen, the same channel full screen, or a library title.
' Going between the corner and full screen only changes its size, so the channel keeps playing.

sub init()
    m.colors = uiColors()
    m.back = uiRect(m.top, 0, 0, 1920, 1080, "0x000000FF")
    m.video = m.top.createChild("Video")
    m.video.enableUI = false
    m.video.observeField("state", "onState")

    m.status = uiLabel(m.top, 0, 0, 0, 0, 22, m.colors.muted)
    m.status.horizAlign = "center"

    m.badge = m.top.createChild("Group")
    m.badgeBox = uiRect(m.badge, 0, 0, 10, 30, m.colors.badge)
    m.badgeText = uiLabel(m.badge, 9, 0, 0, 30, 18, m.colors.white, true)

    m.banner = m.top.createChild("InfoBanner")
    m.banner.observeField("action", "onBannerAction")
    for each field in ["availableSubtitleTracks", "availableAudioTracks", "currentSubtitleTrack", "currentAudioTrack", "globalCaptionMode"]
        m.video.observeField(field, "onTracks")
    end for

    m.retryTimer = newTimer(1, "onRetry")
    m.stallTimer = newTimer(20, "retry")
    m.healthyTimer = newTimer(10, "onHealthy")

    m.mode = "off" ' off, preview, live (full screen) or title
    m.key = "" ' the live channel that is loaded
    layout()
end sub

function newTimer(seconds as integer, callback as string) as object
    timer = m.top.createChild("Timer")
    timer.duration = seconds
    timer.repeat = false
    timer.observeField("fire", callback)
    return timer
end function

' --- What the scene asks for ---

sub showPreview(args as object)
    m.place = args.place
    m.title = args.title
    m.mode = "preview"
    layout()
    loadLive(args.key)
end sub

sub watchLive(args as object)
    m.title = args.title
    m.mode = "live"
    layout()
    m.banner.callFunc("setChannel", args)
    m.banner.callFunc("showBar")
    loadLive(args.key)
end sub

sub watchTitle(args as object)
    leaveLive()
    m.title = args.title
    m.mode = "title"
    layout()
    setStatus("Loading")
    content = CreateObject("roSGNode", "ContentNode")
    content.url = m.global.server + args.url
    content.streamFormat = "hls"
    content.title = args.title
    m.video.content = content
    m.video.control = "play"
    m.video.setFocus(true) ' Roku's own controls take the keys
end sub

sub hide()
    leaveLive()
    m.mode = "off"
    layout()
end sub

function handleKey(key as string) as boolean
    if m.mode = "live" and m.banner.isOpen and key <> "play" then return m.banner.callFunc("handleKey", key)
    if key = "back"
        closeFullScreen()
        return true
    end if
    if m.mode <> "live" then return true
    if key = "OK" and m.failed <> true
        m.banner.callFunc("openMenu")
        return true
    end if
    if key = "play"
        togglePause()
    else if key = "OK"
        m.retries = 0
        startLive()
    end if
    m.banner.callFunc("showBar")
    return true
end function

sub onBannerAction(event as object)
    action = event.getData()
    if action.do = "tune"
        watchLive({ key: action.key, title: action.title })
        m.top.switched = { key: action.key, title: action.title }
    else if action.do = "moreInfo"
        closeFullScreen()
        m.top.moreInfo = action.id
    else if action.do = "captions"
        ' Roku has one captions switch for all apps, the same one as in its own settings.
        if action.id = ""
            m.video.globalCaptionMode = "Off"
        else
            m.video.subtitleTrack = action.id
            m.video.globalCaptionMode = "On"
        end if
        onTracks()
    else if action.do = "audio"
        m.video.audioTrack = action.id
        onTracks()
    end if
end sub

' Passes the stream's captions and audio on to the banner's menu.
sub onTracks()
    if m.mode <> "live" then return
    captions = []
    for each track in listOf(m.video.availableSubtitleTracks)
        captions.push({ id: track.TrackName, name: trackName([track.Description, track.Language], "Captions", captions.count()) })
    end for
    audio = []
    for each track in listOf(m.video.availableAudioTracks)
        audio.push({ id: track.Track, name: trackName([track.Name, track.Language], "Audio", audio.count()) })
    end for
    caption = asText(m.video.currentSubtitleTrack)
    if caption = "" then caption = asText(m.video.subtitleTrack)
    if caption = "" and captions.count() > 0 then caption = captions[0].id
    m.banner.tracks = { captions: captions, captionsOn: m.video.globalCaptionMode = "On", caption: caption, audio: audio, audioId: asText(m.video.currentAudioTrack) }
end sub

function listOf(value as dynamic) as object
    if type(value) = "roArray" then return value
    return []
end function

function trackName(names as object, kind as string, index as integer) as string
    for each name in names
        if asText(name) <> "" then return asText(name)
    end for
    return kind + " " + (index + 1).toStr()
end function

sub closeFullScreen()
    if m.mode = "title" then stopVideo()
    m.mode = "off"
    layout()
    m.top.closed = true ' the scene puts the live channel back in its corner, or hides it
end sub

' --- Live ---

sub loadLive(key as string)
    if m.key = key and m.failed <> true
        if m.paused = true then togglePause()
        return
    end if
    stopVideo()
    m.key = key
    m.retries = 0
    startLive()
end sub

' The server answers once the channel has enough video, which can take a while when ErsatzTV has to start it.
sub startLive()
    stopVideo()
    m.failed = false
    if m.retries = 0 then setStatus("Tuning")
    apiGet(livePath(), "onLiveReady", { timeout: 60, tag: m.key })
end sub

function livePath() as string
    return "/api/hls/" + m.key.EncodeUriComponent() + "/index.m3u8?client=" + m.global.client
end function

sub onLiveReady(event as object)
    response = event.getData()
    if response.tag <> m.key then return
    if not response.ok
        if response.code = 404 and response.data = invalid
            fail("Update the Lineup server to watch live TV")
        else
            print "[live] "; response.error
            retry()
        end if
        return
    end if
    content = CreateObject("roSGNode", "ContentNode")
    content.url = m.global.server + livePath()
    content.streamFormat = "hls"
    content.live = true
    content.title = m.title
    m.video.content = content
    m.video.control = "play"
    m.stallTimer.control = "start"
end sub

sub retry()
    if m.key = "" then return
    stopVideo()
    if m.retries >= 5
        fail("No signal")
        return
    end if
    setStatus("Reconnecting")
    m.retryTimer.duration = [1, 2, 4, 8, 8][m.retries]
    m.retries = m.retries + 1
    m.retryTimer.control = "start"
end sub

sub onRetry()
    if m.key <> "" then startLive()
end sub

sub fail(text as string)
    m.failed = true
    if m.mode = "live" then text = text + chr(10) + "Press OK to try again"
    setStatus(text)
end sub

' Lets the server close the channel, unless the player isn't on one.
sub leaveLive()
    stopVideo()
    if m.key = "" then return
    m.key = ""
    apiGet("/api/hls/stop?client=" + m.global.client, "onLeft", { post: true })
end sub

sub onLeft()
end sub

sub togglePause()
    if m.paused = true
        m.paused = false
        ' After a longer pause the server has let go of the channel, so join it again where it is now.
        if nowSeconds() - m.pausedAt > 15
            m.retries = 0
            startLive()
        else
            m.video.control = "resume"
        end if
    else if m.video.state = "playing"
        m.paused = true
        m.pausedAt = nowSeconds()
        m.stallTimer.control = "stop"
        m.video.control = "pause"
    end if
end sub

' --- Video ---

sub stopVideo()
    apiCancel("onLiveReady")
    for each timer in [m.retryTimer, m.stallTimer, m.healthyTimer]
        timer.control = "stop"
    end for
    m.paused = false
    m.failed = false
    m.banner.tracks = { captions: [], captionsOn: false, caption: "", audio: [], audioId: "" }
    if m.video.content <> invalid
        m.stopping = true
        m.video.control = "stop"
        m.video.content = invalid
        m.stopping = false
    end if
    setStatus("")
end sub

sub onState(event as object)
    if m.stopping = true or m.video.content = invalid then return
    state = event.getData()
    if state = "playing"
        setStatus("")
        onTracks()
        m.stallTimer.control = "stop"
        m.healthyTimer.control = "start"
    else if state = "buffering"
        if m.mode <> "title" then m.stallTimer.control = "start"
    else if state = "error"
        print "[video] "; m.video.errorCode; " "; m.video.errorMsg
        if m.mode = "title"
            setStatus("This title can't be played: " + m.video.errorMsg + chr(10) + "Press Back")
        else
            retry()
        end if
    else if state = "finished"
        if m.mode = "title"
            closeFullScreen()
        else
            retry()
        end if
    end if
end sub

' Only a stream that keeps going has recovered.
sub onHealthy()
    if m.video.state = "playing" then m.retries = 0
end sub

' --- Looks ---

sub layout()
    full = m.mode = "live" or m.mode = "title"
    x = 0 : y = 0 : w = 1920 : h = 1080
    if m.mode = "preview"
        x = m.place.x : y = m.place.y : w = m.place.w : h = m.place.h
    end if
    m.top.visible = m.mode <> "off"
    m.top.fullScreen = full
    m.badge.visible = false
    if m.mode <> "live" then m.banner.callFunc("closeBanner")
    if m.mode = "off" then return

    m.back.translation = [x, y]
    m.back.width = w
    m.back.height = h
    m.video.translation = [x, y]
    m.video.width = w
    m.video.height = h
    m.video.mute = not full
    m.video.enableUI = m.mode = "title"
    m.status.translation = [x + 10, y]
    m.status.width = w - 20
    m.status.height = h
    m.status.wrap = true
    m.status.font = uiFont(22)
    if full then m.status.font = uiFont(32)
    if not full
        m.badge.translation = [x + 12, y + 12]
        m.badgeText.text = m.title
        m.badgeBox.width = widthOf(m.badgeText) + 18
        m.badge.visible = true
    end if
end sub

sub setStatus(text as string)
    m.status.text = text
end sub

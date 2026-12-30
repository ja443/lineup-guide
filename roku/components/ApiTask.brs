sub init()
    m.top.functionName = "request"
end sub

sub request()
    result = { ok: false, code: 0, error: "No answer from the server", data: invalid, tag: m.top.tag }
    port = CreateObject("roMessagePort")
    transfer = CreateObject("roUrlTransfer")
    transfer.setMessagePort(port)
    transfer.setCertificatesFile("common:/certs/ca-bundle.crt")
    transfer.initClientCertificates()
    transfer.enableEncodings(true)
    transfer.retainBodyOnError(true)
    transfer.setUrl(m.top.url)

    if m.top.post
        started = transfer.asyncPostFromString("")
    else
        started = transfer.asyncGetToString()
    end if
    if started
        msg = wait(m.top.timeout * 1000, port)
        if type(msg) = "roUrlEvent"
            result.code = msg.getResponseCode()
            body = msg.getString()
            if body <> "" and (body.left(1) = "{" or body.left(1) = "[") then result.data = ParseJson(body)
            result.ok = result.code >= 200 and result.code < 300
            if result.ok
                result.error = ""
            else if type(result.data) = "roAssociativeArray" and result.data.error <> invalid
                result.error = result.data.error
            else if result.code > 0
                result.error = "HTTP " + result.code.toStr()
            else
                result.error = msg.getFailureReason()
            end if
        else
            transfer.asyncCancel()
        end if
    end if

    if result.ok and result.data <> invalid then shapeTimes(result.data, m.top.shape)
    m.top.response = result
end sub

' The server's times are in milliseconds, which don't fit in an integer.
sub shapeTimes(data as object, shape as string)
    if shape = "guide"
        toSeconds(data, ["start", "end"])
        for each channel in data.channels
            for each programme in channel.programmes
                toSeconds(programme, ["start", "stop"])
            end for
        end for
    else if shape = "now"
        for each channel in data.channels
            if channel.now <> invalid then toSeconds(channel.now, ["start", "stop"])
        end for
    else if shape = "ondemand"
        for each item in data.items
            toSeconds(item, ["nextAiring"])
        end for
    else if shape = "details"
        toSeconds(data, ["premiered"])
        for each showing in data.showings
            toSeconds(showing, ["start", "stop"])
        end for
    end if
end sub

sub toSeconds(item as object, keys as object)
    for each key in keys
        if item[key] <> invalid
            seconds% = item[key] / 1000#
            item[key] = seconds%
        end if
    end for
end sub

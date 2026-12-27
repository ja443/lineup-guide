' Asks the Lineup server for something. callback gets the task's "response" field: { ok, code, error, data, tag }.
' A new request replaces the one still running for the same callback.
function apiGet(path as string, callback as string, options = {} as object) as object
    if m.requests = invalid then m.requests = {}
    apiCancel(callback)
    task = CreateObject("roSGNode", "ApiTask")
    task.url = m.global.server + path
    if options.shape <> invalid then task.shape = options.shape
    if options.tag <> invalid then task.tag = options.tag
    if options.timeout <> invalid then task.timeout = options.timeout
    if options.post <> invalid then task.post = options.post
    task.observeField("response", callback)
    m.requests[callback] = task
    task.control = "RUN"
    return task
end function

sub apiCancel(callback as string)
    if m.requests = invalid or m.requests[callback] = invalid then return
    m.requests[callback].unobserveField("response")
    m.requests[callback].control = "STOP"
    m.requests.delete(callback)
end sub

sub apiCancelAll()
    if m.requests = invalid then return
    for each callback in m.requests.keys()
        apiCancel(callback)
    end for
end sub

' Times are whole seconds since 1970, in UTC.

function nowSeconds() as integer
    return CreateObject("roDateTime").asSeconds()
end function

function floorHalfHour(t as integer) as integer
    return t - (t mod 1800)
end function

function localTime(t as integer) as object
    date = CreateObject("roDateTime")
    date.fromSeconds(t)
    date.toLocalTime()
    return date
end function

' "7:30p", the guide's clock style.
function clockLabel(t as integer) as string
    date = localTime(t)
    hour = date.getHours()
    suffix = "a"
    if hour >= 12 then suffix = "p"
    hour = hour mod 12
    if hour = 0 then hour = 12
    minutes = date.getMinutes().toStr()
    if minutes.len() = 1 then minutes = "0" + minutes
    return hour.toStr() + ":" + minutes + suffix
end function

function dayNames() as object
    return ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
end function

function monthNames() as object
    return ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
end function

' "Sun, Dec 27"
function dayLabel(t as integer) as string
    date = localTime(t)
    return dayNames()[date.getDayOfWeek()] + ", " + monthNames()[date.getMonth() - 1] + " " + date.getDayOfMonth().toStr()
end function

' "Tonight 8:00p", "Tomorrow 9:30p", "Sat 7:00p"
function airingLabel(t as integer) as string
    now = nowSeconds()
    if t <= now then return "On now"
    date = localTime(t)
    days = Int(date.asSeconds() / 86400#) - Int(localTime(now).asSeconds() / 86400#)
    if days <= 0
        day = "Today"
        if date.getHours() >= 17 then day = "Tonight"
    else if days = 1
        day = "Tomorrow"
    else
        day = dayNames()[date.getDayOfWeek()]
    end if
    return day + " " + clockLabel(t)
end function

' "Fri, Jun 28, 1946". Worked out here because premieres are often before 1970, and are UTC dates.
function premiereLabel(t as integer) as string
    days = Int(t / 86400#)
    weekday = ((days + 4) mod 7 + 7) mod 7
    ' Days to a calendar date, in eras of 400 years that start on March 1st.
    z = days + 719468
    era = z \ 146097
    doe = z - era * 146097
    yoe = (doe - doe \ 1460 + doe \ 36524 - doe \ 146096) \ 365
    doy = doe - (365 * yoe + yoe \ 4 - yoe \ 100)
    mp = (5 * doy + 2) \ 153
    day = doy - (153 * mp + 2) \ 5 + 1
    month = mp + 3
    if month > 12 then month = month - 12
    year = yoe + era * 400
    if month <= 2 then year = year + 1
    return dayNames()[weekday] + ", " + monthNames()[month - 1] + " " + day.toStr() + ", " + year.toStr()
end function

using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Http;
using Microsoft.Data.SqlClient;

// Trò chuyện: kết bạn, chat riêng, nhóm. Chỉ người trong phòng đọc được tin của phòng, admin cũng không xem được phòng mình không tham gia.
sealed partial class Api
{
    const int MessageChars = 2000, MessagePage = 50, GroupMembers = 100;

    // Các API /api/chat. Trả (true, kết quả) nếu đã xử lý.
    async Task<(bool, object?)> ChatApi(Db db, HttpContext c, string p)
    {
        if (p != "/api/chat" && !p.StartsWith("/api/chat/", StringComparison.Ordinal)) return (false, null);
        var m = c.Request.Method;
        var me = User(db, c);
        if (m == "GET" && p == "/api/chat") return (true, ChatState(db, me));
        if (m == "POST" && p == "/api/chat/friends") return (true, AskFriend(db, me, UserIn(await Body(c))));
        if (m == "POST" && p == "/api/chat/rooms") return (true, CreateGroup(db, me, await Body(c)));

        var friend = Regex.Match(p, @"\A/api/chat/friends/([0-9]{1,9})(/accept)?\z");
        if (friend.Success)
        {
            var other = int.Parse(friend.Groups[1].Value);
            if (m == "POST" && friend.Groups[2].Success) return (true, AcceptFriend(db, me, other));
            if (m == "DELETE" && !friend.Groups[2].Success) return (true, RemoveFriend(db, me, other));
        }

        var message = Regex.Match(p, @"\A/api/chat/messages/([0-9]{1,9})\z");
        if (m == "DELETE" && message.Success) return (true, RecallMessage(db, me, int.Parse(message.Groups[1].Value)));

        var room = Regex.Match(p, @"\A/api/chat/rooms/([0-9]{1,9})(?:/(messages|read|members)(?:/([0-9]{1,9}))?)?\z");
        if (room.Success)
        {
            var id = int.Parse(room.Groups[1].Value);
            var member = room.Groups[3].Success ? int.Parse(room.Groups[3].Value) : 0;
            switch (m, room.Groups[2].Value, room.Groups[3].Success)
            {
                case ("PATCH", "", false): return (true, RenameGroup(db, me, id, await Body(c)));
                case ("GET", "messages", false): return (true, Messages(db, c, me, id));
                case ("POST", "messages", false): return (true, SendMessage(db, me, id, await Body(c)));
                case ("POST", "read", false): return (true, ReadRoom(db, me, id, await Body(c)));
                case ("POST", "members", false): return (true, AddMembers(db, me, id, await Body(c)));
                case ("DELETE", "members", true): return (true, RemoveMember(db, me, id, member));
            }
        }
        throw new ApiError(404, "Không có API này.");
    }

    // ---- Danh bạ, bạn bè, phòng của người đang đăng nhập ----

    // relation: '' chưa kết bạn, ban đã là bạn, gui mình đã gửi lời mời, nhan người kia gửi cho mình.
    object ChatState(Db db, Dictionary<string, object?> me) => new
    {
        me = Id(me),
        people = db.Rows(@"SELECT u.id,u.username,u.display_name AS name,u.role,u.active,
                CASE WHEN f.status IS NULL THEN '' WHEN f.status='ban' THEN 'ban' WHEN f.requested_by=@p0 THEN 'gui' ELSE 'nhan' END AS relation
            FROM users u LEFT JOIN friendships f ON (f.user_a=@p0 AND f.user_b=u.id) OR (f.user_b=@p0 AND f.user_a=u.id)
            ORDER BY u.display_name,u.id", Id(me)),
        rooms = db.Rows(@"SELECT r.id,r.kind,r.name,r.owner_id,l.id AS last_id,l.user_id AS last_by,l.body AS last_body,l.kind AS last_kind,l.recalled AS last_recalled,
                COALESCE(l.created_at,m.joined_at) AS last_at,
                (SELECT COUNT(*) FROM chat_messages x WHERE x.room_id=r.id AND x.id>m.last_read AND x.user_id<>@p0 AND x.kind='tin' AND x.recalled=0) AS unread,
                (SELECT STRING_AGG(CAST(o.user_id AS nvarchar(max)),',') WITHIN GROUP (ORDER BY o.joined_at,o.user_id) FROM chat_members o WHERE o.room_id=r.id) AS members
            FROM chat_members m JOIN chat_rooms r ON r.id=m.room_id
            OUTER APPLY (SELECT TOP(1) x.* FROM chat_messages x WHERE x.room_id=r.id AND x.id>m.from_id ORDER BY x.id DESC) l
            WHERE m.user_id=@p0 ORDER BY last_at DESC,r.id DESC", Id(me))
    };

    static int UserIn(JsonElement b)
        => Get(b, "user") is { ValueKind: JsonValueKind.Number } v && v.TryGetInt32(out var id) ? id : throw Bad("Thiếu người cần kết bạn.");

    // Mỗi cặp một dòng, mã nhỏ đứng trước. Khoá dòng để hai người bấm cùng lúc không tạo hai lời mời.
    static (int a, int b) Pair(int x, int y) => x < y ? (x, y) : (y, x);
    static Dictionary<string, object?>? Friendship(Db db, int x, int y)
    {
        var (a, b) = Pair(x, y);
        return db.Row("SELECT status,requested_by FROM friendships WITH(UPDLOCK,HOLDLOCK) WHERE user_a=@p0 AND user_b=@p1", a, b);
    }

    static Dictionary<string, object?> ActiveUser(Db db, int id)
        => db.Row("SELECT id,display_name FROM users WHERE id=@p0 AND active=1", id) ?? throw new ApiError(404, "Không có tài khoản này, hoặc tài khoản đã khoá.");

    // Thông báo không gắn với thửa nào thì để trống tờ và thửa.
    static void Tell(Db db, int user, string message)
        => db.Exec("INSERT INTO notifications(user_id,sheet,parcel_no,message,created_at) VALUES(@p0,'','',@p1,@p2)", user, message, Now());

    object AskFriend(Db db, Dictionary<string, object?> me, int other)
    {
        if (other == Id(me)) throw Bad("Không tự kết bạn với chính mình.");
        ActiveUser(db, other);
        db.Begin();
        var now = Friendship(db, Id(me), other);
        if (now == null)
        {
            var (a, b) = Pair(Id(me), other);
            db.Exec("INSERT INTO friendships(user_a,user_b,requested_by,status,created_at) VALUES(@p0,@p1,@p2,'cho',@p3)", a, b, Id(me), Now());
        }
        else if (S(now, "status") == "cho" && (int)now["requested_by"]! == other) BecomeFriends(db, me, other); // người kia đã mời trước
        db.Commit();
        return new { ok = true };
    }

    object AcceptFriend(Db db, Dictionary<string, object?> me, int other)
    {
        db.Begin();
        var now = Friendship(db, Id(me), other);
        if (now == null || S(now, "status") != "cho" || (int)now["requested_by"]! != other) throw new ApiError(409, "Lời mời kết bạn không còn.");
        BecomeFriends(db, me, other);
        db.Commit();
        return new { ok = true };
    }

    // Thành bạn thì có ngay phòng chat riêng. Từng là bạn thì dùng lại phòng cũ, tin cũ còn nguyên.
    static void BecomeFriends(Db db, Dictionary<string, object?> me, int other)
    {
        var (a, b) = Pair(Id(me), other);
        db.Exec("UPDATE friendships SET status='ban' WHERE user_a=@p0 AND user_b=@p1", a, b);
        var pair = $"{a}-{b}";
        if (db.Scalar("SELECT id FROM chat_rooms WHERE pair_key=@p0", pair) == null)
        {
            var room = (int)db.Scalar("INSERT INTO chat_rooms(kind,pair_key,created_at) OUTPUT inserted.id VALUES('rieng',@p0,@p1)", pair, Now())!;
            foreach (var id in new[] { a, b }) db.Exec("INSERT INTO chat_members(room_id,user_id,joined_at) VALUES(@p0,@p1,@p2)", room, id, Now());
        }
        Tell(db, other, $"{S(me, "display_name")} đã đồng ý kết bạn với bạn.");
    }

    // Từ chối, huỷ lời mời hoặc huỷ kết bạn. Phòng chat riêng vẫn còn để xem lại nhưng không nhắn tiếp được.
    object RemoveFriend(Db db, Dictionary<string, object?> me, int other)
    {
        var (a, b) = Pair(Id(me), other);
        db.Exec("DELETE FROM friendships WHERE user_a=@p0 AND user_b=@p1", a, b);
        return new { ok = true };
    }

    static bool AreFriends(Db db, int x, int y)
    {
        var (a, b) = Pair(x, y);
        return db.Scalar("SELECT 1 FROM friendships WHERE user_a=@p0 AND user_b=@p1 AND status='ban'", a, b) != null;
    }

    // ---- Tin nhắn ----

    // Người ngoài phòng nhận cùng một câu trả lời dù phòng có hay không.
    static Dictionary<string, object?> Room(Db db, Dictionary<string, object?> me, int id)
        => db.Row("SELECT r.id,r.kind,r.name,r.owner_id,r.pair_key,m.from_id FROM chat_rooms r JOIN chat_members m ON m.room_id=r.id WHERE r.id=@p0 AND m.user_id=@p1", id, Id(me))
            ?? throw new ApiError(404, "Không có cuộc trò chuyện này.");

    // Trang tin mới nhất, hoặc trang trước tin ?before. Người vào nhóm sau chỉ thấy tin từ lúc vào.
    object Messages(Db db, HttpContext c, Dictionary<string, object?> me, int id)
    {
        var room = Room(db, me, id);
        var before = int.TryParse(c.Request.Query["before"].FirstOrDefault(), out var n) ? n : int.MaxValue;
        var rows = db.Rows($"SELECT TOP({MessagePage + 1}) id,user_id,kind,body,created_at,recalled FROM chat_messages WHERE room_id=@p0 AND id>@p1 AND id<@p2 ORDER BY id DESC", id, (int)room["from_id"]!, before);
        var more = rows.Count > MessagePage;
        if (more) rows.RemoveAt(MessagePage);
        rows.Reverse();
        return new { messages = rows, more };
    }

    // kind: tin (người gửi) hoặc he (dòng hệ thống như thêm người, đổi tên).
    static int AddMessage(Db db, int room, int user, string kind, string body)
        => (int)db.Scalar("INSERT INTO chat_messages(room_id,user_id,kind,body,created_at) OUTPUT inserted.id VALUES(@p0,@p1,@p2,@p3,@p4)", room, user, kind, body[..Math.Min(MessageChars, body.Length)], Now())!;

    object SendMessage(Db db, Dictionary<string, object?> me, int id, JsonElement b)
    {
        var text = Text(Get(b, "text"), "Tin nhắn", MessageChars);
        var room = Room(db, me, id);
        if (S(room, "kind") == "rieng")
        {
            var other = S(room, "pair_key").Split('-').Select(int.Parse).First(x => x != Id(me));
            ActiveUser(db, other);
            if (!AreFriends(db, Id(me), other)) throw new ApiError(403, "Hai người không còn là bạn. Kết bạn lại để nhắn tiếp.");
        }
        var message = AddMessage(db, id, Id(me), "tin", text);
        db.Exec("UPDATE chat_members SET last_read=@p0 WHERE room_id=@p1 AND user_id=@p2 AND last_read<@p0", message, id, Id(me));
        return new { id = message };
    }

    // Thu hồi tin của mình: xoá hẳn nội dung, để lại dòng "đã thu hồi".
    object RecallMessage(Db db, Dictionary<string, object?> me, int id)
    {
        if (db.Exec("UPDATE chat_messages SET recalled=1,body='' WHERE id=@p0 AND user_id=@p1 AND kind='tin'", id, Id(me)) == 0)
            throw new ApiError(404, "Không có tin này trong các tin bạn đã gửi.");
        return new { ok = true };
    }

    // Đã đọc tới tin upTo, không vượt quá tin mới nhất của phòng.
    object ReadRoom(Db db, Dictionary<string, object?> me, int id, JsonElement b)
    {
        Room(db, me, id);
        var upTo = Get(b, "upTo");
        if (upTo.ValueKind != JsonValueKind.Number || !upTo.TryGetInt32(out var last)) throw Bad("Thiếu mã tin.");
        db.Exec(@"UPDATE m SET last_read=x.id FROM chat_members m
            CROSS APPLY (SELECT MAX(id) AS id FROM chat_messages WHERE room_id=m.room_id AND id<=@p0) x
            WHERE m.room_id=@p1 AND m.user_id=@p2 AND m.last_read<x.id", last, id, Id(me));
        return new { ok = true };
    }

    // ---- Nhóm ----

    static string GroupName(JsonElement b) => Text(Get(b, "name"), "Tên nhóm", 100);

    // Danh sách người thêm vào nhóm: phải là bạn của người thêm và tài khoản còn hoạt động.
    static List<Dictionary<string, object?>> Invited(Db db, Dictionary<string, object?> me, JsonElement b)
    {
        var list = Get(b, "members");
        if (list.ValueKind != JsonValueKind.Array || list.GetArrayLength() is 0 or > GroupMembers) throw Bad("Chọn ít nhất một người vào nhóm.");
        return list.EnumerateArray().Select(x => x.ValueKind == JsonValueKind.Number && x.TryGetInt32(out var id) ? id : throw Bad("Danh sách người không hợp lệ."))
            .Distinct().Select(id => AreFriends(db, Id(me), id) ? ActiveUser(db, id) : throw new ApiError(403, "Chỉ thêm được bạn bè của mình vào nhóm.")).ToList();
    }

    object CreateGroup(Db db, Dictionary<string, object?> me, JsonElement b)
    {
        var name = GroupName(b);
        var people = Invited(db, me, b);
        db.Begin();
        var room = (int)db.Scalar("INSERT INTO chat_rooms(kind,name,owner_id,created_at) OUTPUT inserted.id VALUES('nhom',@p0,@p1,@p2)", name, Id(me), Now())!;
        db.Exec("INSERT INTO chat_members(room_id,user_id,joined_at) VALUES(@p0,@p1,@p2)", room, Id(me), Now());
        Join(db, me, room, name, people);
        db.Commit();
        return new { id = room };
    }

    static void Join(Db db, Dictionary<string, object?> me, int room, string name, List<Dictionary<string, object?>> people)
    {
        var last = Convert.ToInt32(db.Scalar("SELECT COALESCE(MAX(id),0) FROM chat_messages WHERE room_id=@p0", room));
        foreach (var x in people)
        {
            db.Exec("INSERT INTO chat_members(room_id,user_id,joined_at,from_id,last_read) VALUES(@p0,@p1,@p2,@p3,@p3)", room, Id(x), Now() + 1, last);
            Tell(db, Id(x), $"{S(me, "display_name")} đã thêm bạn vào nhóm {name}.");
        }
        AddMessage(db, room, Id(me), "he", $"{S(me, "display_name")} đã thêm {string.Join(", ", people.Select(x => S(x, "display_name")))}");
    }

    // Trưởng nhóm đổi tên, thêm và bớt người.
    static Dictionary<string, object?> OwnGroup(Db db, Dictionary<string, object?> me, int id)
    {
        var room = Room(db, me, id);
        if (S(room, "kind") != "nhom") throw Bad("Đây không phải nhóm.");
        if ((int)room["owner_id"]! != Id(me)) throw new ApiError(403, "Chỉ trưởng nhóm làm được việc này.");
        return room;
    }

    object RenameGroup(Db db, Dictionary<string, object?> me, int id, JsonElement b)
    {
        OwnGroup(db, me, id);
        var name = GroupName(b);
        db.Begin();
        db.Exec("UPDATE chat_rooms SET name=@p0 WHERE id=@p1", name, id);
        AddMessage(db, id, Id(me), "he", $"{S(me, "display_name")} đã đổi tên nhóm thành {name}");
        db.Commit();
        return new { ok = true };
    }

    object AddMembers(Db db, Dictionary<string, object?> me, int id, JsonElement b)
    {
        var room = OwnGroup(db, me, id);
        var people = Invited(db, me, b);
        db.Begin();
        var now = db.Rows("SELECT user_id FROM chat_members WITH(UPDLOCK,HOLDLOCK) WHERE room_id=@p0", id).Select(x => (int)x["user_id"]!).ToHashSet();
        people.RemoveAll(x => now.Contains(Id(x)));
        if (now.Count + people.Count > GroupMembers) throw Bad($"Nhóm tối đa {GroupMembers} người.");
        if (people.Count > 0) Join(db, me, id, S(room, "name"), people);
        db.Commit();
        return new { ok = true };
    }

    // Tự rời nhóm, hoặc trưởng nhóm đưa người khác ra. Trưởng nhóm rời thì người vào sớm nhất lên thay.
    object RemoveMember(Db db, Dictionary<string, object?> me, int id, int member)
    {
        var room = member == Id(me) ? Room(db, me, id) : OwnGroup(db, me, id);
        if (S(room, "kind") != "nhom") throw Bad("Đây không phải nhóm.");
        db.Begin();
        if (db.Exec("DELETE FROM chat_members WHERE room_id=@p0 AND user_id=@p1", id, member) == 0) throw new ApiError(404, "Người này không ở trong nhóm.");
        var name = db.Scalar("SELECT display_name FROM users WHERE id=@p0", member) as string;
        AddMessage(db, id, Id(me), "he", member == Id(me) ? $"{name} đã rời nhóm" : $"{S(me, "display_name")} đã đưa {name} ra khỏi nhóm");
        if ((int)room["owner_id"]! == member)
            db.Exec("UPDATE chat_rooms SET owner_id=COALESCE((SELECT TOP(1) user_id FROM chat_members WHERE room_id=@p0 ORDER BY joined_at,user_id),owner_id) WHERE id=@p0", id);
        if (member != Id(me)) Tell(db, member, $"{S(me, "display_name")} đã đưa bạn ra khỏi nhóm {S(room, "name")}.");
        db.Commit();
        return new { ok = true };
    }
}

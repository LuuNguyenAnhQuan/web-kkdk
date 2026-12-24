using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Security.Cryptography;
using Microsoft.Data.SqlClient;

sealed class ApiError(int status, string message) : Exception(message)
{
    public int Status { get; } = status;
}

sealed partial class Api(string connection, string publicDir, string mapDir)
{
    readonly Dictionary<string, string> roles = new() { ["admin"]="Admin", ["nhap"]="Nhân viên", ["kiem"]="Đội trưởng" };
    readonly Dictionary<string, JsonElement> land = JsonSerializer.Deserialize<Dictionary<string, JsonElement>>(File.ReadAllText(Path.Combine(publicDir,"loai_dat.json")))!;
    readonly Dictionary<string, int> colors = JsonSerializer.Deserialize<Dictionary<string,int>>(File.ReadAllText(Path.Combine(publicDir,"mau_loai_dat.json")))!;
    static readonly Dictionary<string,string> labels = new() { ["owner_name"]="Chủ sử dụng", ["owner_id"]="Số định danh", ["owner_address"]="Địa chỉ", ["land_use"]="Loại đất (MĐSD)", ["phone"]="Số điện thoại", ["reg_type"]="Cấp mới / cấp đổi" };
    static readonly string[] importFields = ["owner_name","owner_address","land_use"];
    const long SessionMs = 28800000, LockMs = 900000;
    static long Now() => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
    static string Hash(string value) => Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(value)));
    static string Password(string value) => BCrypt.Net.BCrypt.HashPassword(Hash(value));
    // Băm giả để tên không tồn tại mất thời gian như sai mật khẩu, không dò được tên đăng nhập.
    static readonly string NoUserHash = Password(Guid.NewGuid().ToString());
    static ApiError Bad(string msg) => new(400,msg);
    static bool Duplicate(SqlException e) => e.Number is 2627 or 2601;
    static JsonElement Get(JsonElement x,string key) => x.ValueKind == JsonValueKind.Object && x.TryGetProperty(key,out var v) ? v : default;
    static bool Null(JsonElement x) => x.ValueKind is JsonValueKind.Null or JsonValueKind.Undefined;
    static string Str(JsonElement x) => x.ValueKind switch
    {
        JsonValueKind.String => x.GetString()!, JsonValueKind.Null => "null", JsonValueKind.Undefined => "undefined",
        JsonValueKind.Object => "[object Object]", JsonValueKind.Array => string.Join(",",x.EnumerateArray().Select(v=>Null(v)?"":Str(v))),
        JsonValueKind.Number => NumberString(x.GetDouble()), _ => x.GetRawText()
    };
    static string NumberString(double value)
    {
        if(value==0) return "0";
        string s=value.ToString("R",System.Globalization.CultureInfo.InvariantCulture);
        if(!s.Contains('E')) return s;
        var parts=s.Split('E');
        int exp=int.Parse(parts[1],System.Globalization.CultureInfo.InvariantCulture);
        if(exp>=-6&&exp<21)
        {
            string digits=parts[0].TrimStart('-').Replace(".","");
            int point=exp+1;
            string result=point<=0?"0."+new string('0',-point)+digits:point>=digits.Length?digits+new string('0',point-digits.Length):digits.Insert(point,".");
            return value<0?"-"+result:result;
        }
        return parts[0]+"e"+(exp>=0?"+":"")+exp;
    }
    static string CoalesceString(JsonElement x) => Null(x) ? "" : Str(x);
    static double Num(JsonElement x)
    {
        if (x.ValueKind == JsonValueKind.Null || x.ValueKind == JsonValueKind.False) return 0;
        if (x.ValueKind == JsonValueKind.True) return 1;
        if (x.ValueKind == JsonValueKind.Undefined || x.ValueKind == JsonValueKind.Object) return double.NaN;
        var s = Str(x).Trim();
        if (s.Length == 0) return 0;
        if (s.StartsWith("0x",StringComparison.OrdinalIgnoreCase) || s.StartsWith("0b",StringComparison.OrdinalIgnoreCase) || s.StartsWith("0o",StringComparison.OrdinalIgnoreCase))
        {
            int radix=char.ToLowerInvariant(s[1]) switch {'x'=>16,'b'=>2,_=>8};
            double result=0;
            if(s.Length==2) return double.NaN;
            foreach(char ch in s[2..])
            {
                int digit="0123456789abcdef".IndexOf(char.ToLowerInvariant(ch));
                if(digit<0||digit>=radix) return double.NaN;
                result=result*radix+digit;
            }
            return result;
        }
        return double.TryParse(s,System.Globalization.NumberStyles.Float,System.Globalization.CultureInfo.InvariantCulture,out var n) ? n : double.NaN;
    }
    static bool Truth(JsonElement x) => x.ValueKind switch { JsonValueKind.Null or JsonValueKind.Undefined or JsonValueKind.False => false, JsonValueKind.String => x.GetString()!.Length>0, JsonValueKind.Number=>Num(x)!=0, _=>true };
    static string Text(JsonElement x,string name,int max,bool required=true)
    {
        if (!Null(x) && x.ValueKind != JsonValueKind.String) throw Bad($"{name} phải là chữ.");
        return Text(Null(x)?"":x.GetString()!,name,max,required);
    }
    static string Text(string value,string name,int max,bool required=true)
    {
        string v=value.Trim().Trim('\uFEFF').Trim();
        if(required && v.Length==0) throw Bad($"Thiếu {name}.");
        if(v.Length>max) throw Bad($"{name} quá {max} ký tự.");
        return v;
    }
    static string Sheet(string? s) => s!=null && !s.EndsWith(' ') && Regex.IsMatch(s,@"\A[A-Za-z0-9_.\- ]{1,40}\z") ? s : throw Bad("Tên tờ bản đồ không hợp lệ.");
    static string ParcelNo(string s) => Regex.IsMatch(s,@"\A[0-9]{1,6}\z") ? s : throw Bad("Số thửa không hợp lệ.");
    static string S(Dictionary<string,object?> row,string key) => (string)row[key]!;
    static int Id(Dictionary<string,object?> row) => (int)row["id"]!;
    static void Audit(Db db,int? id,string action,string detail="")
        => db.Exec("INSERT INTO audit(at,user_id,action,detail) VALUES(@p0,@p1,@p2,@p3)",Now(),id,action,detail[..Math.Min(500,detail.Length)]);
    static async Task<JsonElement> Body(HttpContext ctx,int limit=65536)
    {
        if(ctx.Request.ContentLength>limit) throw new ApiError(413,"Dữ liệu gửi lên quá lớn.");
        using var stream=new MemoryStream();
        byte[] buffer=new byte[8192];
        int read;
        while((read=await ctx.Request.Body.ReadAsync(buffer,ctx.RequestAborted))>0)
        {
            if(stream.Length+read>limit) throw new ApiError(413,"Dữ liệu gửi lên quá lớn.");
            stream.Write(buffer,0,read);
        }
        if(stream.Length==0) return JsonSerializer.SerializeToElement(new {});
        try { using var parsed=JsonDocument.Parse(stream.ToArray()); return parsed.RootElement.Clone(); }
        catch(JsonException) { throw Bad("JSON không hợp lệ."); }
    }
    public void EnsureAdmin(Db db)
    {
        db.Begin();
        if(Convert.ToInt32(db.Scalar("SELECT COUNT(*) FROM users WITH(UPDLOCK,HOLDLOCK)"))>0) { db.Commit(); return; }
        var username=Environment.GetEnvironmentVariable("KKDK_ADMIN_USER");
        var pw=Environment.GetEnvironmentVariable("KKDK_ADMIN_PASS");
        if(string.IsNullOrEmpty(username)||pw==null||!PasswordRule.Ok(pw,username)) throw new InvalidOperationException("Chưa có tài khoản. Đặt KKDK_ADMIN_USER và KKDK_ADMIN_PASS rồi chạy lại. "+PasswordRule.Text);
        db.Exec("INSERT INTO users(username,display_name,role,pass_hash,created_at) VALUES(@p0,N'Quản trị','admin',@p1,@p2)",username,Password(pw),Now());
        Audit(db,null,"bootstrap_admin",username); db.Commit();
    }
    static string? Token(HttpContext c) => c.Request.Cookies["kkdk_sid"];
    static Dictionary<string,object?> User(Db db,HttpContext c,params string[] permitted)
    {
        var token=Token(c);
        var u=token==null?null:db.Row("SELECT u.id,u.username,u.display_name,u.role,u.active,s.expires_at FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=@p0",Hash(token));
        if(u==null||(long)u["expires_at"]!<Now()||(int)u["active"]! ==0) throw new ApiError(401,"Chưa đăng nhập.");
        if(permitted.Length>0&&!permitted.Contains(S(u,"role"))) throw new ApiError(403,"Vai trò này không được làm việc đó.");
        return u;
    }
    object Profile(Dictionary<string,object?> u)=> new { username=u["username"],display_name=u["display_name"],role=u["role"],role_name=roles[S(u,"role")] };
    object Login(Db db,HttpContext c,JsonElement b)
    {
        var username=Text(Get(b,"username"),"Tên đăng nhập",64);
        var pw=Get(b,"password"); var pass=pw.ValueKind==JsonValueKind.String?pw.GetString()!:"";
        long now=Now();
        var address=LoginGuard.Address(c);
        var from=address==null?"":" từ "+address; // ghi vào nhật ký khi chạy sau proxy
        if(LoginGuard.Blocked(address,username,now)) throw new ApiError(429,"Nhập sai quá nhiều lần từ địa chỉ này. Thử lại sau 15 phút.");
        db.Begin();
        var u=db.Row("SELECT * FROM users WITH(UPDLOCK,HOLDLOCK) WHERE username=@p0",username);
        if(u!=null&&(long)u["locked_until"]!>now)
        {
            Audit(db,Id(u),"login_locked",username+from); db.Commit();
            throw new ApiError(429,"Tài khoản tạm khoá do nhập sai nhiều lần. Thử lại sau 15 phút.");
        }
        bool usable=u!=null&&(int)u["active"]! !=0;
        bool match=BCrypt.Net.BCrypt.Verify(Hash(pass),usable?S(u!,"pass_hash"):NoUserHash);
        if(!usable||!match)
        {
            if(u!=null) db.Scalar("UPDATE users SET failed_count=failed_count+1, locked_until=CASE WHEN failed_count+1>=@p2 THEN @p0 ELSE 0 END OUTPUT inserted.failed_count WHERE id=@p1",now+LockMs,Id(u),LoginGuard.AccountLimit);
            LoginGuard.Failed(address,username,now);
            Audit(db,u==null?null:Id(u),"login_fail",username+from); db.Commit();
            throw new ApiError(401,"Sai tên đăng nhập hoặc mật khẩu.");
        }
        LoginGuard.Succeeded(address,username);
        db.Exec("UPDATE users SET failed_count=0,locked_until=0,last_login=@p0 WHERE id=@p1",now,Id(u!));
        var token=Convert.ToBase64String(RandomNumberGenerator.GetBytes(32)).TrimEnd('=').Replace('+','-').Replace('/','_');
        db.Exec("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(@p0,@p1,@p2)",Hash(token),Id(u!),now+SessionMs);
        Audit(db,Id(u!),"login",username+from); db.Commit();
        db.Exec("DELETE FROM sessions WHERE expires_at<@p0",now);
        c.Response.Headers.SetCookie=$"kkdk_sid={token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800"+(Environment.GetEnvironmentVariable("KKDK_HTTPS")=="1"?"; Secure":"");
        return Profile(u!);
    }
    Dictionary<string,int> ReadColors(Db db,bool locked=false)
    {
        var row=db.Row("SELECT value FROM settings "+(locked?"WITH(UPDLOCK,HOLDLOCK) ":"")+"WHERE [key]='land_colors'");
        return row==null?new(colors):JsonSerializer.Deserialize<Dictionary<string,int>>(S(row,"value"))!;
    }
    object WriteColors(Db db,JsonElement b,bool patch)
    {
        if(b.ValueKind!=JsonValueKind.Object) throw Bad("Mã đất hoặc số màu không hợp lệ.");
        foreach(var p in b.EnumerateObject())
        {
            if(!land.ContainsKey(p.Name)||(!(patch&&p.Value.ValueKind==JsonValueKind.Null)&&
                (p.Value.ValueKind!=JsonValueKind.Number||Num(p.Value)<0||Num(p.Value)>255||Num(p.Value)%1!=0))) throw Bad("Mã đất hoặc số màu không hợp lệ.");
        }
        db.Begin();
        var updated=ReadColors(db,true);
        if(!patch) updated.Clear();
        foreach(var p in b.EnumerateObject()) { if(Null(p.Value)) updated.Remove(p.Name); else updated[p.Name]=(int)Num(p.Value); }
        var json=JsonSerializer.Serialize(updated);
        if(db.Exec("UPDATE settings SET value=@p0 WHERE [key]='land_colors'",json)==0)
            db.Exec("INSERT INTO settings([key],value) VALUES('land_colors',@p0)",json);
        db.Commit(); return updated;
    }
    object Users(Db db,HttpContext c,string p,JsonElement body,Dictionary<string,object?> u)
    {
        var m=c.Request.Method;
        if(m=="GET"&&p=="/api/users") return new { users=db.Rows("SELECT id,username,display_name,role,active,last_login FROM users ORDER BY id") };
        if(m=="POST"&&p=="/api/users")
        {
            var username=Text(Get(body,"username"),"Tên đăng nhập",64).ToLowerInvariant(); // trang đăng nhập luôn đổi về chữ thường
            if(!Regex.IsMatch(username,@"\A[A-Za-z0-9_.]{3,64}\z")) throw Bad("Tên đăng nhập chỉ gồm chữ, số, dấu chấm, gạch dưới.");
            var display=Text(Get(body,"display_name"),"Họ tên",100);
            var role=Text(Get(body,"role"),"Vai trò",10);
            if(!roles.ContainsKey(role)) throw Bad("Vai trò không hợp lệ.");
            var pw=Get(body,"password");
            if(pw.ValueKind!=JsonValueKind.String||!PasswordRule.Ok(pw.GetString()!,username)) throw Bad(PasswordRule.Text);
            try
            {
                int id=(int)db.Scalar("INSERT INTO users(username,display_name,role,pass_hash,created_at) OUTPUT inserted.id VALUES(@p0,@p1,@p2,@p3,@p4)",username,display,role,Password(pw.GetString()!),Now())!;
                Audit(db,Id(u),"create_user",$"{username} ({role})"); c.Response.StatusCode=201; return new {id,username};
            }
            catch(SqlException e) when(Duplicate(e)) { throw new ApiError(409,"Tên đăng nhập đã có."); }
        }
        var match=Regex.Match(p,@"\A/api/users/([0-9]+)\z");
        if(m=="PATCH"&&match.Success)
        {
            int.TryParse(match.Groups[1].Value,out var id);
            if(id==Id(u)) throw Bad("Không tự đổi quyền hoặc khoá chính mình ở đây.");
            var role=Get(body,"role"); var active=Get(body,"active"); var pw=Get(body,"password");
            if(role.ValueKind!=JsonValueKind.Undefined&&!roles.ContainsKey(Str(role))) throw Bad("Vai trò không hợp lệ.");
            db.Begin();
            var target=db.Scalar("SELECT username FROM users WITH(UPDLOCK) WHERE id=@p0",id) as string??throw new ApiError(404,"Không có tài khoản này.");
            if(pw.ValueKind!=JsonValueKind.Undefined&&(pw.ValueKind!=JsonValueKind.String||!PasswordRule.Ok(pw.GetString()!,target))) throw Bad(PasswordRule.Text);
            if(role.ValueKind!=JsonValueKind.Undefined) db.Exec("UPDATE users SET role=@p0 WHERE id=@p1",Str(role),id);
            if(active.ValueKind!=JsonValueKind.Undefined) db.Exec("UPDATE users SET active=@p0 WHERE id=@p1",Truth(active)?1:0,id);
            if(active.ValueKind!=JsonValueKind.Undefined&&!Truth(active)) db.Exec("DELETE FROM sessions WHERE user_id=@p0",id); // mở khoá lại không làm sống phiên cũ
            if(pw.ValueKind!=JsonValueKind.Undefined)
            {
                db.Exec("UPDATE users SET pass_hash=@p0,failed_count=0,locked_until=0 WHERE id=@p1",Password(pw.GetString()!),id);
                db.Exec("DELETE FROM sessions WHERE user_id=@p0",id);
            }
            // Object.keys của JavaScript trả chỉ số cho mảng/chuỗi, và rỗng cho số/boolean.
            IEnumerable<string> keys=body.ValueKind switch
            {
                JsonValueKind.Array => Enumerable.Range(0,body.GetArrayLength()).Select(i=>i.ToString()),
                JsonValueKind.String => Enumerable.Range(0,body.GetString()!.Length).Select(i=>i.ToString()),
                JsonValueKind.Number or JsonValueKind.True or JsonValueKind.False => [],
                _ => body.EnumerateObject().Select(x=>x.Name)
            };
            Audit(db,Id(u),"update_user",$"id={id} "+string.Join(",",keys)); db.Commit();
            return new {ok=true};
        }
        throw new ApiError(404,"Không có API này.");
    }
    public async Task<object> Handle(HttpContext c,string p)
    {
        using var db=new Db(connection);
        var m=c.Request.Method;
        if(m=="POST"&&p=="/api/login") return Login(db,c,await Body(c));
        if(m=="POST"&&p=="/api/logout")
        {
            if(Token(c) is string token) db.Exec("DELETE FROM sessions WHERE token_hash=@p0",Hash(token));
            c.Response.Headers.SetCookie="kkdk_sid=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0"; return new {ok=true};
        }
        if(m=="GET"&&p=="/api/me") return Profile(User(db,c));
        if(p=="/api/avatar") return await Avatar(db,c);
        if(p=="/api/land-colors")
        {
            if(m=="GET") { User(db,c); return ReadColors(db); }
            if(m is "PUT" or "PATCH") { User(db,c,"admin"); return WriteColors(db,await Body(c),m=="PATCH"); }
        }
        if(m=="GET"&&p=="/api/meta") { User(db,c); return new {roles,land_use=land}; }
        if(m=="GET"&&p=="/api/changes")
        {
            var viewer=User(db,c); var sheet=Sheet(c.Request.Query["sheet"].FirstOrDefault());
            var all=c.Request.Query["all"]=="1"; // lịch sử biến động xem cả lần đã huỷ
            return new {changes=Changes(db,sheet).Where(x=>!HiddenChange(x,viewer)).Where(x=>all?Convert.ToInt32(x["hidden"])==0:S(x,"status")!="huy").Select(ChangeView).ToArray()};
        }
        // Xoá (ẩn) lịch sử: chỉ lần đã huỷ; lần đã duyệt đang tạo ra ranh trên bản đồ.
        if(m=="DELETE"&&p=="/api/changes")
        {
            User(db,c,"admin","kiem"); var sheet=Sheet(c.Request.Query["sheet"].FirstOrDefault());
            return new {deleted=db.Exec("UPDATE parcel_changes SET hidden=1 WHERE sheet=@p0 AND status='huy' AND hidden=0",sheet)};
        }
        var hide=Regex.Match(p,@"\A/api/changes/([0-9]+)\z");
        if(m=="DELETE"&&hide.Success&&int.TryParse(hide.Groups[1].Value,out var hideId))
        {
            User(db,c,"admin","kiem");
            if(db.Exec("UPDATE parcel_changes SET hidden=1 WHERE id=@p0 AND status='huy' AND hidden=0",hideId)==0)
                throw new ApiError(409,"Chỉ xoá được biến động đã huỷ.");
            return new {deleted=1};
        }
        var review=Regex.Match(p,@"\A/api/changes/([0-9]+)/(approve|cancel)\z");
        if(m=="POST"&&review.Success&&int.TryParse(review.Groups[1].Value,out var changeId))
            return ReviewChange(db,User(db,c),changeId,review.Groups[2].Value=="approve");
        var change=Regex.Match(p,@"\A/api/changes/([^/]+)\z");
        if(m=="POST"&&change.Success)
        {
            var u=User(db,c); var result=CreateChange(db,u,Sheet(Uri.UnescapeDataString(change.Groups[1].Value)),await Body(c,8*1024*1024));
            c.Response.StatusCode=201; return result;
        }
        if(m=="GET"&&p=="/api/parcels")
        {
            var viewer=User(db,c); var sheet=Sheet(c.Request.Query["sheet"].FirstOrDefault());
            return new {sheet,parcels=VisibleParcels(db,viewer,sheet)};
        }
        if(m=="GET"&&p=="/api/maps") { User(db,c); return new {maps=db.Rows("SELECT m.sheet,m.ma_xa,m.ten_xa,m.tinh,m.label_level,m.dgn_name,m.gtp_name,m.sha256,m.uploaded_at,u.username AS uploaded_by,u.display_name AS uploaded_by_name,u.role AS uploaded_by_role FROM map_files m JOIN users u ON u.id=m.uploaded_by WHERE m.id IN (SELECT MAX(id) FROM map_files WHERE deleted=0 GROUP BY sheet) ORDER BY m.sheet")}; }
        var mm=Regex.Match(p,@"\A/api/maps/([^/]+)(?:/(dgn|gtp))?\z");
        if(mm.Success)
        {
            var sheet=Sheet(Uri.UnescapeDataString(mm.Groups[1].Value));
            if(m=="PUT"&&!mm.Groups[2].Success) { var u=User(db,c,"admin","nhap","kiem"); return await SaveMap(db,c,u,sheet); }
            if(m=="DELETE"&&!mm.Groups[2].Success) { var u=User(db,c,"admin"); return DeleteMap(db,u,sheet); }
            if(m=="GET"&&mm.Groups[2].Success) { User(db,c); await SendMap(db,c,sheet,mm.Groups[2].Value); return null!; }
        }
        var hm=Regex.Match(p,@"\A/api/sheets/([^/]+)/history\z");
        if(m=="GET"&&hm.Success)
        {
            var viewer=User(db,c); var sheet=Sheet(Uri.UnescapeDataString(hm.Groups[1].Value));
            // Người nhập không xem được giá trị kê khai chưa duyệt của người khác.
            return new {sheet,history=db.Rows("SELECT p.parcel_no,h.field,"+HistoryOld+","+HistoryNew+",h.at,h.kind,u.username,u.display_name AS by_name FROM parcel_history h JOIN parcels p ON p.id=h.parcel_id JOIN users u ON u.id=h.user_id WHERE p.sheet=@p0 AND (@p1=1 OR h.kind<>'sua' OR p.status='duyet' OR p.declared_by=@p2 OR EXISTS(SELECT 1 FROM parcel_history m WHERE m.parcel_id=p.id AND m.user_id=@p2 AND m.kind='sua')) ORDER BY h.id",sheet,IsReviewer(viewer)?1:0,Id(viewer))};
        }
        var im=Regex.Match(p,@"\A/api/sheets/([^/]+)/import\z");
        if(m=="PUT"&&im.Success)
        {
            var u=User(db,c,"admin","nhap","kiem"); var sheet=Sheet(Uri.UnescapeDataString(im.Groups[1].Value));
            return Import(db,u,sheet,await Body(c,8*1024*1024));
        }
        var pm=Regex.Match(p,@"\A/api/parcels/([^/]+)/([^/]+)(/history)?\z");
        if(pm.Success)
        {
            var sheet=Sheet(Uri.UnescapeDataString(pm.Groups[1].Value)); var no=ParcelNo(Uri.UnescapeDataString(pm.Groups[2].Value));
            if(m=="GET")
            {
                var viewer=User(db,c);
                var row=Parcel(db,sheet,no);
                if(pm.Groups[3].Success)
                {
                    var history=row==null?[]:db.Rows("SELECT TOP(200) h.field,"+HistoryOld+","+HistoryNew+",h.at,h.kind,u.display_name AS by_name FROM parcel_history h JOIN parcels p ON p.id=h.parcel_id JOIN users u ON u.id=h.user_id WHERE h.parcel_id=@p0 ORDER BY h.id DESC",Id(row),IsReviewer(viewer)?1:0,Id(viewer));
                    if(row!=null&&S(row,"status")!="duyet"&&!SeesDraft(db,row,viewer))
                    {
                        // Chỉ giữ phần đã công bố: bỏ các lần sửa sau lần duyệt gần nhất.
                        var approvedAt=Convert.ToInt64(db.Scalar("SELECT COALESCE(MAX(at),0) FROM parcel_history WHERE parcel_id=@p0 AND kind='duyet' AND new_value LIKE 'duyet%'",Id(row)));
                        history=history.Where(h=>S(h,"kind")!="sua"||(long)h["at"]!<=approvedAt).ToList();
                    }
                    foreach(var h in history) h["field_label"]=FieldLabel(S(h,"field"));
                    return new {history};
                }
                if(row==null) return new {sheet,parcel_no=no,owner_name="",owner_id="",owner_address="",land_use="",phone="",reg_type="",version=0,removed=0,status="chua",review_note="",declared_name=(string?)null,updated_at=(long?)null};
                return ForViewer(db,db.Row(ParcelSelect+"WHERE p.id=@p0",Id(row))!,viewer);
            }
            if(m=="PUT"&&!pm.Groups[3].Success) { var u=User(db,c,"admin","nhap","kiem");return Save(db,u,sheet,no,await Body(c)); }
            if(m=="DELETE"&&!pm.Groups[3].Success) { var u=User(db,c,"admin","kiem");return DeleteParcel(db,u,sheet,no); }
        }
        if(m=="GET"&&p=="/api/sheets") { User(db,c);return new {sheets=db.Rows("SELECT sheet,ma_xa,to_ban_do,ten_xa,thua_count,imported_at FROM gtp_sheets ORDER BY sheet")}; }
        var gm=Regex.Match(p,@"\A/api/sheets/([^/]+)/gtp\z");
        if(gm.Success)
        {
            var sheet=Sheet(Uri.UnescapeDataString(gm.Groups[1].Value));
            if(m=="GET") { User(db,c);return ReadGtp(db,sheet); }
            if(m=="PUT") { var u=User(db,c,"admin","nhap","kiem");return SaveGtp(db,u,sheet,await Body(c,8*1024*1024)); }
        }
        var extra=await Extra(db,c,p);
        if(extra.Item1) return extra.Item2!;
        var chat=await ChatApi(db,c,p);
        if(chat.Item1) return chat.Item2!;
        var drawing=await DrawingApi(db,c,p);
        if(drawing.Item1) return drawing.Item2!;
        var field=await FieldApi(db,c,p);
        if(field.Item1) return field.Item2!;
        if(p=="/api/users"||p.StartsWith("/api/users/",StringComparison.Ordinal))
        {
            var u=User(db,c,"admin");
            var patch=Regex.Match(p,@"\A/api/users/([0-9]+)\z");
            if(m=="PATCH"&&patch.Success&&int.TryParse(patch.Groups[1].Value,out var id)&&id==Id(u))
                throw Bad("Không tự đổi quyền hoặc khoá chính mình ở đây.");
            var b=(m=="POST"&&p=="/api/users")||(m=="PATCH"&&patch.Success)?await Body(c):default;
            return Users(db,c,p,b,u);
        }
        throw new ApiError(404,"Không có API này.");
    }
}




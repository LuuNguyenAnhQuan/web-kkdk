using System.Text.Json;

sealed partial class Api
{
    sealed record Shape(string no, double[][] ring, double area);
    sealed record ChangeData(Shape[] before, Shape[] after, int[] parents, Dictionary<string,double?>? previousAreas = null, string? inheritedUse = null);
    static ChangeData Data(Dictionary<string,object?> r) => JsonSerializer.Deserialize<ChangeData>(S(r,"data"))!;
    static IEnumerable<string> Touch(ChangeData d) => d.before.Concat(d.after).Select(x=>x.no).Distinct();
    static List<Dictionary<string,object?>> Changes(Db db,string sheet) =>
        db.Rows("SELECT c.*,u.display_name AS created_name,v.display_name AS reviewed_name,u.username AS created_user,v.username AS reviewed_user FROM parcel_changes c JOIN users u ON u.id=c.created_by LEFT JOIN users v ON v.id=c.reviewed_by WHERE c.sheet=@p0 ORDER BY c.id",sheet);
    static object ChangeView(Dictionary<string,object?> r)
    {
        var result=new Dictionary<string,object?>(r); result["data"]=Data(r); return result;
    }
    static HashSet<string> ChangedNos(Db db,string sheet) =>
        Changes(db,sheet).Where(r=>S(r,"status")!="huy").SelectMany(r=>Touch(Data(r))).ToHashSet();
    static void LockSheet(Db db,string sheet)
    {
        db.Rows("SELECT id FROM parcels WITH(UPDLOCK,HOLDLOCK) WHERE sheet=@p0",sheet);
        db.Rows("SELECT id FROM parcel_changes WITH(UPDLOCK,HOLDLOCK) WHERE sheet=@p0",sheet);
        db.Rows("SELECT id FROM map_drawings WITH(UPDLOCK,HOLDLOCK) WHERE sheet=@p0",sheet);
    }
    static double Finite(JsonElement x)
    {
        if(x.ValueKind!=JsonValueKind.Number || !x.TryGetDouble(out var n) || !double.IsFinite(n)) throw Bad("Toạ độ hoặc diện tích không hợp lệ.");
        return n;
    }
    static Shape ReadShape(JsonElement x,bool numbered)
    {
        var no=numbered?ParcelNo(CoalesceString(Get(x,"no"))):"";
        var ring=Get(x,"ring");
        if(ring.ValueKind!=JsonValueKind.Array || ring.GetArrayLength() is <3 or >5000) throw Bad("Ranh phải có từ 3 đến 5000 đỉnh.");
        var pts=ring.EnumerateArray().Select(p=>{
            if(p.ValueKind!=JsonValueKind.Array || p.GetArrayLength()!=2) throw Bad("Đỉnh ranh không hợp lệ.");
            return new[]{Finite(p[0]),Finite(p[1])};
        }).ToArray();
        var area=Finite(Get(x,"area"));
        if(area<=0) throw Bad("Diện tích phải lớn hơn 0.");
        return new(no,pts,area);
    }
    static Shape[] ReadShapes(JsonElement b,string key,bool numbered)
    {
        var a=Get(b,key);
        if(a.ValueKind!=JsonValueKind.Array || a.GetArrayLength() is <1 or >100) throw Bad("Danh sách ranh không hợp lệ.");
        return a.EnumerateArray().Select(x=>ReadShape(x,numbered)).ToArray();
    }
    static double RingArea(double[][] r)
    {
        double s=0;
        for(int i=0;i<r.Length;i++)
        {
            var a=r[i]; var b=r[(i+1)%r.Length];
            s+=(a[0]-r[0][0])*(b[1]-r[0][1])-(b[0]-r[0][0])*(a[1]-r[0][1]);
        }
        return Math.Abs(s)/2;
    }
    static void EnsureShape(Db db,string sheet,Shape s,string landUse="")
    {
        if(Parcel(db,sheet,s.no,true)==null)
            db.Exec("INSERT INTO parcels(sheet,parcel_no,land_use,area) VALUES(@p0,@p1,@p2,@p3)",sheet,s.no,landUse,s.area);
    }
    static void SetShape(Db db,string sheet,Shape s,int removed)
        => db.Exec("UPDATE parcels SET area=@p0,removed=@p1,version=version+1 WHERE sheet=@p2 AND parcel_no=@p3",s.area,removed,sheet,s.no);
    static void ChangeHistory(Db db,string sheet,ChangeData d,Dictionary<string,object?> u,string action)
    {
        var msg=$"{action}: thửa {string.Join(", ",d.before.Select(x=>x.no))} → {string.Join(", ",d.after.Select(x=>x.no))}, bởi {S(u,"display_name")}";
        foreach(var no in Touch(d))
        {
            var row=Parcel(db,sheet,no)!;
            var snapshot=JsonSerializer.Serialize(new {owner_name=row["owner_name"],owner_address=row["owner_address"],owner_id=row["owner_id"],phone=row["phone"],land_use=row["land_use"],reg_type=row["reg_type"]});
            History(db,Id(row),"bd",snapshot,msg,Id(u),Now(),"bd");
        }
        Audit(db,Id(u),"parcel_change",sheet+": "+msg);
    }
    object CreateChange(Db db,Dictionary<string,object?> u,string sheet,JsonElement b)
    {
        var kind=CoalesceString(Get(b,"kind"));
        var before=ReadShapes(b,"before",true);
        var rings=ReadShapes(b,"rings",false);
        if(before.Select(x=>x.no).Distinct().Count()!=before.Length ||
           !(kind=="tach" && before.Length==1 && rings.Length==2 || kind=="gop" && before.Length>=2 && rings.Length==1))
            throw Bad("Số thửa trước và sau biến động không hợp lệ.");
        var p=Get(b,"parents");
        if(p.ValueKind!=JsonValueKind.Array || p.GetArrayLength()>100) throw Bad("Danh sách biến động cha không hợp lệ.");
        var parents=p.EnumerateArray().Select(x=>x.ValueKind==JsonValueKind.Number && x.TryGetInt32(out int n) && n>0?n:throw Bad("Mã biến động cha không hợp lệ.")).ToHashSet();
        var max=Get(b,"maxNo");
        if(max.ValueKind!=JsonValueKind.Number || !max.TryGetInt32(out int maxNo) || maxNo<0 || maxNo>999999) throw Bad("Số thửa lớn nhất không hợp lệ.");
        var use=Text(Get(b,"landUse"),"Loại đất",60,false);
        db.Begin(); LockSheet(db,sheet);
        var map=db.Row("SELECT TOP(1) sha256 FROM map_files WITH(UPDLOCK,HOLDLOCK) WHERE sheet=@p0 AND deleted=0 ORDER BY id DESC",sheet)
            ?? throw new ApiError(409,"Tờ bản đồ chưa lưu trên máy chủ.");
        var sha=S(map,"sha256");
        if(!Null(Get(b,"map_sha"))&&CoalesceString(Get(b,"map_sha"))!=sha) throw new ApiError(409,"Bản đồ đã được nạp lại, hãy mở lại tờ.");
        var all=Changes(db,sheet);
        var active=all.Where(x=>S(x,"status")!="huy").ToArray();
        var current=before.Select(s=>active.LastOrDefault(x=>Touch(Data(x)).Contains(s.no))).Where(x=>x!=null).Select(x=>Id(x!)).ToHashSet();
        if(before.Any(s=>active.Any(x=>HiddenChange(x,u)&&Touch(Data(x)).Contains(s.no)))) throw new ApiError(409,"Thửa đang có biến động chờ duyệt của người khác.");
        if(!current.SetEquals(parents)) throw new ApiError(409,"Thửa vừa có biến động khác. Hãy tải lại tờ.");
        // Loại đất riêng của từng thửa trước biến động (thiếu thì dùng landUse chung).
        var uses=Get(b,"before").EnumerateArray().Select(x=>Null(Get(x,"landUse"))?use:Text(Get(x,"landUse"),"Loại đất",60,false)).ToArray();
        for(int i=0;i<before.Length;i++)
        {
            var s=before[i];
            if(Parcel(db,sheet,s.no,true) is {} gone && (int)gone["removed"]! ==2) throw new ApiError(409,"Thửa đã bị xoá.");
            if(Parcel(db,sheet,s.no,true) is {} row && (int)row["removed"]! !=0 && active.Any(x=>Touch(Data(x)).Contains(s.no))) throw new ApiError(409,"Thửa đã bị bỏ.");
            EnsureShape(db,sheet,s,uses[i]);
        }
        // Tổng diện tích hình sau biến động phải bằng trước đó.
        double was=before.Sum(s=>RingArea(s.ring)), now=rings.Sum(s=>RingArea(s.ring));
        if(was<=0||Math.Abs(now-was)>was*0.005) throw Bad("Ranh sau biến động không khớp diện tích trước đó.");
        // Diện tích gửi lên phải tỉ lệ với hình, và không lệch quá 20% so với diện tích đang lưu.
        var scale=rings.Sum(s=>s.area)/now;
        if(rings.Any(s=>Math.Abs(s.area-RingArea(s.ring)*scale)>s.area*0.005+0.01)) throw Bad("Diện tích các mảnh không khớp với ranh.");
        var stored=before.Select(s=>(double?)Parcel(db,sheet,s.no)!["area"]).ToArray();
        if(stored.All(a=>a>0)&&Math.Abs(rings.Sum(s=>s.area)-stored.Sum(a=>a!.Value))>stored.Sum(a=>a!.Value)*0.2)
            throw Bad("Diện tích sau biến động lệch quá 20% so với diện tích đang lưu.");
        var keep=before.MinBy(x=>int.Parse(x.no))!;
        Shape[] after;
        if(kind=="tach")
        {
            maxNo=Math.Max(maxNo,before.Max(x=>int.Parse(x.no)));
            var drawn=DrawnNos(db,sheet); // số đã giữ cho thửa mới vẽ trên web
            foreach(var n in all.SelectMany(x=>Touch(Data(x))).Concat(drawn)) maxNo=Math.Max(maxNo,int.Parse(n));
            maxNo=Math.Max(maxNo,Convert.ToInt32(db.Scalar("SELECT COALESCE(MAX(TRY_CAST(parcel_no AS int)),0) FROM parcels WHERE sheet=@p0",sheet)));
            maxNo=Math.Max(maxNo,Convert.ToInt32(db.Scalar("SELECT COALESCE(MAX(TRY_CAST(t.so_thua AS int)),0) FROM gtp_thua t JOIN gtp_sheets s ON s.id=t.sheet_id WHERE s.sheet=@p0",sheet)));
            if(maxNo>=999999) throw Bad("Đã hết số thửa có thể cấp.");
            // Người dùng chọn mảnh giữ số: rings[0] giữ số cũ, rings[1] lấy số mới.
            // Số của lần tách đã huỷ (còn trống) được dùng lại trước, nhỏ nhất trước.
            var taken=active.SelectMany(x=>Touch(Data(x))).Concat(drawn).ToHashSet();
            // Số đang có trên bản đồ vừa nạp (client gửi lên) thì không dùng lại.
            var onMap=Get(b,"onMap");
            if(onMap.ValueKind==JsonValueKind.Array) foreach(var x in onMap.EnumerateArray()) taken.Add(CoalesceString(x));
            var free=all.Where(x=>S(x,"status")=="huy"&&S(x,"kind")=="tach").Select(Data)
                .SelectMany(d=>d.after.Select(a=>a.no).Except(d.before.Select(s=>s.no)))
                .Where(n=>!taken.Contains(n) && Parcel(db,sheet,n,true) is {} r && (int)r["removed"]! ==1
                    && Convert.ToInt32(db.Scalar("SELECT COUNT(*) FROM gtp_thua t JOIN gtp_sheets s ON s.id=t.sheet_id WHERE s.sheet=@p0 AND TRY_CAST(t.so_thua AS int)=@p1",sheet,int.Parse(n)))==0)
                .OrderBy(int.Parse).FirstOrDefault();
            after=[rings[0] with {no=keep.no},rings[1] with {no=free??(maxNo+1).ToString()}];
            var parentUse=S(Parcel(db,sheet,keep.no)!,"land_use");
            if(free!=null) db.Exec("UPDATE parcels SET land_use=@p0,declared_by=NULL WHERE sheet=@p1 AND parcel_no=@p2",parentUse,sheet,free);
            EnsureShape(db,sheet,after[1],parentUse);
        }
        else after=[rings[0] with {no=keep.no}];
        var previousAreas=before.ToDictionary(s=>s.no,s=>(double?)Parcel(db,sheet,s.no)!["area"]);
        var data=new ChangeData(before,after,parents.Order().ToArray(),previousAreas,kind=="tach"?S(Parcel(db,sheet,keep.no)!,"land_use"):null);
        foreach(var s in before.Where(s=>!after.Any(a=>a.no==s.no))) SetShape(db,sheet,s,1);
        foreach(var s in after) SetShape(db,sheet,s,0);
        int id=(int)db.Scalar("INSERT INTO parcel_changes(sheet,kind,status,map_sha,data,created_by,created_at) OUTPUT inserted.id VALUES(@p0,@p1,'cho',@p2,@p3,@p4,@p5)",sheet,kind,sha,JsonSerializer.Serialize(data),Id(u),Now())!;
        ChangeHistory(db,sheet,data,u,kind=="tach"?"Tách thửa":"Gộp thửa");
        foreach(var s in before) Notify(db,u,Parcel(db,sheet,s.no)!,kind=="tach"?"tách":"gộp");
        db.Commit(); return new {id,data};
    }
    object ReviewChange(Db db,Dictionary<string,object?> u,int id,bool approve)
    {
        var initial=db.Row("SELECT sheet FROM parcel_changes WHERE id=@p0",id)??throw new ApiError(404,"Không thấy biến động.");
        var sheet=S(initial,"sheet"); db.Begin(); LockSheet(db,sheet);
        var list=Changes(db,sheet); var row=list.Single(x=>Id(x)==id); var data=Data(row);
        var status=S(row,"status"); bool reviewer=S(u,"role") is "admin" or "kiem";
        if(approve)
        {
            if(!reviewer) throw new ApiError(403,"Không có quyền duyệt biến động.");
            if(status!="cho" || data.parents.Any(p=>!list.Any(x=>Id(x)==p&&S(x,"status")=="duyet"))) throw new ApiError(409,"Biến động hoặc biến động cha chưa đủ điều kiện duyệt.");
        }
        else
        {
            if(!reviewer && !(status=="cho"&&(int)row["created_by"]! ==Id(u))) throw new ApiError(403,"Không có quyền huỷ biến động.");
            if(status=="huy" || list.Any(x=>Id(x)>id&&S(x,"status")!="huy"&&Touch(Data(x)).Intersect(Touch(data)).Any())) throw new ApiError(409,"Có biến động sau liên quan hoặc biến động đã huỷ.");
            foreach(var s in data.after.Where(s=>!data.before.Any(b=>b.no==s.no)))
            {
                var parcel=Parcel(db,sheet,s.no,true)!;
                var inherited=data.inheritedUse??S(Parcel(db,sheet,data.before[0].no)!,"land_use"); // loại đất lúc tách
                if(new[]{"owner_name","owner_id","owner_address","phone","reg_type"}.Any(f=>!string.IsNullOrWhiteSpace(S(parcel,f))) || S(parcel,"land_use") is var lu && lu.Length>0 && lu!=inherited)
                    throw new ApiError(409,"Thửa mới đã có dữ liệu nhập. Xoá trống (và trả loại đất như thửa gốc) trước khi huỷ.");
                SetShape(db,sheet,s,1);
            }
            foreach(var s in data.before)
            {
                double? area=data.previousAreas!=null?data.previousAreas[s.no]:s.area;
                db.Exec("UPDATE parcels SET area=@p0,removed=0,version=version+1 WHERE sheet=@p1 AND parcel_no=@p2",area,sheet,s.no);
            }
        }
        db.Exec("UPDATE parcel_changes SET status=@p0,reviewed_by=@p1,reviewed_at=@p2 WHERE id=@p3",approve?"duyet":"huy",Id(u),Now(),id);
        ChangeHistory(db,sheet,data,u,approve?"Duyệt biến động":"Huỷ biến động");
        db.Commit(); return new {ok=true};
    }
}


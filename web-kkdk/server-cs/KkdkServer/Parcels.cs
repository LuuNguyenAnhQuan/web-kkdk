using System.Text.Json;
using System.Text.Encodings.Web;
using System.Text.RegularExpressions;
using System.Data;
using Microsoft.Data.SqlClient;

sealed partial class Api
{
    static Dictionary<string,object?>? Parcel(Db db,string sheet,string no,bool locked=false)
        => db.Row("SELECT * FROM parcels "+(locked?"WITH(UPDLOCK,HOLDLOCK) ":"")+"WHERE sheet=@p0 AND parcel_no=@p1",sheet,no);
    const string ParcelSelect="SELECT p.parcel_no,p.owner_name,p.owner_id,p.owner_address,p.land_use,p.area,p.source,p.updated_at,p.phone,p.reg_type,p.version,p.removed,p.status,p.review_note,d.display_name AS declared_name,d.username AS declared_user,p.id,p.published,p.declared_by FROM parcels p LEFT JOIN users d ON d.id=p.declared_by ";
    static Dictionary<string,string> Fields(JsonElement b,bool import) => new()
    {
        ["owner_name"]=Text(Get(b,"owner_name"),"Chủ sử dụng",500,false),
        ["owner_address"]=Text(Get(b,"owner_address"),"Địa chỉ",500,false),
        ["land_use"]=Text(Get(b,"land_use"),"Loại đất",60,false)
    };
    static void History(Db db,int parcel,string field,object? oldValue,string newValue,int user,long now,string kind="sua")
        => db.Exec("INSERT INTO parcel_history(parcel_id,field,old_value,new_value,user_id,at,kind) VALUES(@p0,@p1,@p2,@p3,@p4,@p5,@p6)",parcel,field,oldValue,newValue,user,now,kind);
    object Save(Db db,Dictionary<string,object?> u,string sheet,string no,JsonElement b)
    {
        var input=Fields(b,false);
        input["owner_id"]=Text(Get(b,"owner_id"),"Số định danh",20,false);
        db.Begin();
        var row=Parcel(db,sheet,no,true);
        if(row!=null&&(int)row["removed"]! ==2) throw new ApiError(409,"Thửa đã bị xoá.");
        if(row!=null&&S(row,"status")=="duyet") throw new ApiError(409,"Thửa đã được duyệt, không sửa nữa.");
        if(row!=null&&(int)row["removed"]! !=0)
        {
            if(ChangedNos(db,sheet).Contains(no)) throw new ApiError(409,"Thửa đã bị bỏ do biến động.");
            db.Exec("UPDATE parcels SET removed=0 WHERE id=@p0",Id(row)); // số của lần tách đã huỷ được dùng lại
        }
        // Trường không gửi lên thì giữ nguyên: người sau chỉ đè đúng những trường mình sửa.
        if(row!=null) foreach(var f in input.Keys.ToArray()) if(Null(Get(b,f))) input[f]=S(row,f);
        var oldLand=row==null?null:S(row,"land_use");
        var use=input["land_use"];
        if(use.Length>0&&use!=oldLand&&!use.Split('+').All(land.ContainsKey)) throw Bad("Loại đất không có trong danh mục.");
        if(input["owner_id"].Length>0&&!Regex.IsMatch(input["owner_id"],@"\A[0-9A-Za-z]{6,20}\z")) throw Bad("Số định danh chỉ gồm chữ và số, 6–20 ký tự.");
        long now=Now(); int uid=Id(u);
        if(row==null)
        {
            db.Exec("INSERT INTO parcels(sheet,parcel_no,updated_by,updated_at) VALUES(@p0,@p1,@p2,@p3)",sheet,no,uid,now);
            row=Parcel(db,sheet,no,true)!;
        }
        var version=Get(b,"version");
        if(!Null(version)&&Num(version)!=(int)row["version"]!) throw new ApiError(409,"Thửa này vừa được người khác sửa. Tải lại rồi sửa tiếp.");
        // Trường không gửi lên thì giữ nguyên.
        var phone=Get(b,"phone"); input["phone"]=Null(phone)?S(row,"phone"):Text(phone,"Số điện thoại",20,false);
        var reg=Get(b,"reg_type"); input["reg_type"]=Null(reg)?S(row,"reg_type"):Text(reg,"Loại cấp",5,false);
        if(input["phone"].Length>0&&!Regex.IsMatch(input["phone"],@"\A[0-9 +().\-]{3,20}\z")) throw Bad("Số điện thoại chỉ gồm chữ số và + ( ) . -");
        if(input["reg_type"] is not ("" or "moi" or "doi")) throw Bad("Chỉ chọn cấp mới hoặc cấp đổi.");
        var changes=labels.Keys.Where(f=>S(row,f)!=input[f]).ToList();
        foreach(var f in changes) History(db,Id(row),f,row[f],input[f],uid,now);
        if(changes.Count>0)
        {
            Notify(db,u,row,"sửa "+string.Join(", ",changes.Select(f=>labels[f]))+" của");
            if(S(row,"status")=="chua") db.Exec("UPDATE parcels SET published=@p0 WHERE id=@p1",Snapshot(row),Id(row));
        }
        if(changes.Count>0)
            db.Exec("UPDATE parcels SET owner_name=@p0,owner_id=@p1,owner_address=@p2,land_use=@p3,updated_by=@p4,updated_at=@p5,source=@p6,phone=@p8,reg_type=@p9,declared_by=COALESCE(declared_by,@p4),status='da',review_note='',version=version+1 WHERE id=@p7",
                input["owner_name"],input["owner_id"],input["owner_address"],use,uid,now,changes.Any(importFields.Contains)?"sua":row["source"],Id(row),input["phone"],input["reg_type"]);
        Audit(db,uid,"save_parcel",$"{sheet}/{no}: "+(changes.Count==0?"không đổi":string.Join(",",changes)));
        db.Commit();
        return new {ok=true,changed=changes.Select(f=>labels[f]).ToArray()};
    }
    // Xoá mềm (removed=2): dữ liệu và lịch sử vẫn nằm trong CSDL.
    object DeleteParcel(Db db,Dictionary<string,object?> u,string sheet,string no)
    {
        db.Begin(); LockSheet(db,sheet);
        if(ChangedNos(db,sheet).Contains(no)) throw new ApiError(409,"Thửa có biến động. Huỷ biến động trước khi xoá.");
        long now=Now(); int uid=Id(u);
        var row=Parcel(db,sheet,no,true);
        if(row==null)
        {
            db.Exec("INSERT INTO parcels(sheet,parcel_no,updated_by,updated_at) VALUES(@p0,@p1,@p2,@p3)",sheet,no,uid,now);
            row=Parcel(db,sheet,no,true)!;
        }
        if((int)row["removed"]! ==2) throw new ApiError(409,"Thửa đã bị xoá.");
        db.Exec("UPDATE parcels SET removed=2,updated_by=@p0,updated_at=@p1,version=version+1 WHERE id=@p2",uid,now,Id(row));
        History(db,Id(row),"removed","","Xoá thửa",uid,now);
        Audit(db,uid,"delete_parcel",$"{sheet}/{no}");
        db.Commit();
        return new {ok=true};
    }
    // Khôi phục thửa đã xoá mềm. Trạng thái duyệt giữ như trước khi xoá.
    object RestoreParcel(Db db,Dictionary<string,object?> u,string sheet,string no)
    {
        db.Begin(); LockSheet(db,sheet);
        if(ChangedNos(db,sheet).Contains(no)) throw new ApiError(409,"Thửa có biến động. Huỷ biến động trước.");
        var row=Parcel(db,sheet,no,true)??throw new ApiError(404,"Không có thửa này.");
        if((int)row["removed"]! !=2) throw new ApiError(409,"Thửa này không ở trạng thái đã xoá.");
        long now=Now(); int uid=Id(u);
        db.Exec("UPDATE parcels SET removed=0,version=version+1 WHERE id=@p0",Id(row));
        History(db,Id(row),"removed","Xoá thửa","Khôi phục thửa",uid,now,"bd");
        Audit(db,uid,"restore_parcel",$"{sheet}/{no}");
        db.Commit();
        return new {ok=true};
    }
    static JsonElement[] ArrayRows(JsonElement b,string key)
    {
        var r=Get(b,key);
        if(r.ValueKind!=JsonValueKind.Array||r.GetArrayLength()==0||r.GetArrayLength()>20000) throw Bad("Danh sách thửa không hợp lệ.");
        return r.EnumerateArray().ToArray();
    }
    object Import(Db db,Dictionary<string,object?> u,string sheet,JsonElement b)
    {
        var rows=ArrayRows(b,"rows");
        var counts=rows.GroupBy(r=>Str(Get(r,"parcel_no"))).ToDictionary(g=>g.Key,g=>g.Count());
        var duplicates=counts.Where(x=>x.Value>1).Select(x=>x.Key).ToArray();
        var keptManual=new List<string>();var errors=new List<object>();
        int added=0,updated=0,unchanged=0; long now=Now(); int uid=Id(u);
        db.Begin();
        // Giữ khóa toàn bộ phạm vi tờ, kể cả các số thửa chưa tồn tại.
        var existing=db.Rows("SELECT * FROM parcels WITH(UPDLOCK,HOLDLOCK) WHERE sheet=@p0",sheet);
        var changedNos=ChangedNos(db,sheet);
        var byNo=existing.ToDictionary(row=>S(row,"parcel_no"),StringComparer.Ordinal);
        // Máy chủ không tự đọc được file bản đồ nên dữ liệu gửi lên có thể bị sửa. Tờ đã có dữ liệu
        // thì Nhân viên chỉ thêm được thửa mới (số và diện tích), không đổi thửa cũ, không ghi tên chủ.
        bool limited=!IsReviewer(u)&&existing.Count>0;
        foreach(var r in rows)
        {
            var no=CoalesceString(Get(r,"parcel_no"));
            if(counts.GetValueOrDefault(no)>1) continue;
            if(limited&&byNo.TryGetValue(no,out var locked))
            {
                if((int)locked["removed"]! ==0&&importFields.Any(f=>S(locked,f)!=CoalesceString(Get(r,f)).Trim()))keptManual.Add(no);else unchanged++;
                continue;
            }
            if(byNo.TryGetValue(no,out var existingRow)&&(int)existingRow["removed"]! !=0)
            {
                if(changedNos.Contains(no)||(int)existingRow["removed"]! ==2) continue; // đã gộp mất hoặc bị xoá: không làm sống lại
                db.Exec("UPDATE parcels SET removed=0 WHERE id=@p0",Id(existingRow));
            }
            Dictionary<string,string> values;
            try
            {
                ParcelNo(no); values=Fields(r,true);
                if(values["land_use"].Length>0&&!Regex.IsMatch(values["land_use"],@"\A[A-Z]{3}(\+[A-Z]{3})*\z")) throw Bad("Mã loại đất không hợp lệ.");
            }
            catch(ApiError e) {errors.Add(new {parcel_no=no[..Math.Min(10,no.Length)],error=e.Message});continue;}
            var num=Num(Get(r,"area")); double? area=num>0&&num<1e9?num:null;
            if(!byNo.TryGetValue(no,out var row))
            {
                if(limited) foreach(var f in importFields) values[f]="";
                db.Exec("INSERT INTO parcels(sheet,parcel_no,owner_name,owner_address,land_use,area,source) VALUES(@p0,@p1,@p2,@p3,@p4,@p5,'nhan')",sheet,no,values["owner_name"],values["owner_address"],values["land_use"],area);
                added++;continue;
            }
            
            bool frozen=changedNos.Contains(no);
            var diff=importFields.Where(f=>S(row,f)!=values[f]).ToArray();
            // Thửa đã có người kê khai (chờ duyệt, đã duyệt, trả lại): nạp lại tờ không được đè.
            if(S(row,"status")!="chua")
            {
                if(diff.Length>0)keptManual.Add(no);else unchanged++;
                continue;
            }
            if(S(row,"source")=="sua")
            {
                if(diff.Length>0)keptManual.Add(no);else unchanged++;
                if(!frozen&&area!=null&&!Equals(area,row["area"]))db.Exec("UPDATE parcels SET area=@p0 WHERE id=@p1",area,Id(row));
                continue;
            }
            foreach(var f in diff)History(db,Id(row),f,row[f],values[f],uid,now,"nap");
            db.Exec("UPDATE parcels SET owner_name=@p0,owner_address=@p1,land_use=@p2,area=@p3,source=@p6,version=version+@p5 WHERE id=@p4",values["owner_name"],values["owner_address"],values["land_use"],frozen?row["area"]:area??row["area"],Id(row),diff.Length>0?1:0,frozen?row["source"]:"nhan");
            if(diff.Length>0)updated++;else unchanged++;
        }
        var missing=byNo.Values.Where(x=>!counts.ContainsKey(S(x,"parcel_no")) && !changedNos.Contains(S(x,"parcel_no")) && (int)x["removed"]! ==0).OrderBy(Id).Select(x=>S(x,"parcel_no")).ToArray();
        Audit(db,uid,"import_parcels",$"{sheet}: +{added} ~{updated} giữ sửa tay {keptManual.Count}");
        db.Commit();
        return new {added,updated,unchanged,keptManual,duplicates,errors,missing};
    }
    static readonly JsonSerializerOptions GtpJson = new() { Encoder=JavaScriptEncoder.UnsafeRelaxedJsonEscaping };
    object SaveGtp(Db db,Dictionary<string,object?> u,string sheet,JsonElement b)
    {
        var meta=Get(b,"meta");
        var ma=Text(Get(meta,"MaXa"),"Mã xã",20);
        var to=Text(CoalesceString(Get(meta,"soHieuBanDo")),"Số tờ",10);
        var ten=Text(Get(meta,"TenXa"),"Tên xã",100,false);
        if(sheet!=$"{ma}-{to}")throw Bad("Khoá tờ không khớp mã xã và số tờ.");
        var rows=ArrayRows(b,"thua");
        using var table=new DataTable();
        table.Columns.Add("sheet_id",typeof(int));table.Columns.Add("thua_dat_id",typeof(string));table.Columns.Add("so_thua",typeof(string));
        table.Columns.Add("dien_tich",typeof(double));table.Columns.Add("dia_chi",typeof(string));table.Columns.Add("owners",typeof(string));
        table.Columns.Add("ring_elems",typeof(string));table.Columns.Add("label_ids",typeof(string));
        foreach(var t in rows)
        {
            var id=Text(CoalesceString(Get(t,"thuaDatId")),"Mã thửa",20);
            var so=Text(CoalesceString(Get(t,"soThuTuThua")),"Số thửa",10);
            if(!Regex.IsMatch(so,@"\A[0-9]{1,6}\z"))throw Bad($"Số thửa không hợp lệ: {so}");
            var dt=Num(Get(t,"dienTich"));
            if(!double.IsFinite(dt)||dt<0||dt>1e9)throw Bad("Diện tích không hợp lệ.");
            var dc=Text(CoalesceString(Get(t,"diaChi")),"Địa chỉ",300,false);
            var o=Get(t,"owners");var r=Get(t,"ringElems");var li=Get(t,"labelIds");
            var owners=o.ValueKind==JsonValueKind.Array?o.EnumerateArray().Take(4).Select(x=>Text(Str(x),"Chủ sử dụng",200,false)).Where(x=>x.Length>0).ToArray():[];
            var ring=r.ValueKind==JsonValueKind.Array?r.EnumerateArray().Take(50000).Select(Num).Where(double.IsFinite).ToArray():[];
            var ids=new Dictionary<string,object?>();
            foreach(var f in new[]{"soThua","dienTich","loaiDat"}){var x=Get(li,f);ids[f]=Null(x)?null:x;}
            table.Rows.Add(0,id,so,dt,dc,JsonSerializer.Serialize(owners,GtpJson),JsonSerializer.Serialize(ring),JsonSerializer.Serialize(ids,GtpJson));
        }
        try
        {
            db.Begin(); LockSheet(db,sheet);
            db.Row("SELECT id FROM gtp_sheets WITH(UPDLOCK,HOLDLOCK) WHERE sheet=@p0",sheet);
            db.Exec("DELETE FROM gtp_sheets WHERE sheet=@p0",sheet);
            int sid=(int)db.Scalar("INSERT INTO gtp_sheets(sheet,ma_xa,to_ban_do,ten_xa,thua_count,imported_by,imported_at) OUTPUT inserted.id VALUES(@p0,@p1,@p2,@p3,@p4,@p5,@p6)",sheet,ma,to,ten,rows.Length,Id(u),Now())!;
            foreach(DataRow row in table.Rows)row["sheet_id"]=sid;
            using var bulk=new SqlBulkCopy(db.Connection,SqlBulkCopyOptions.CheckConstraints,db.Transaction);
            bulk.DestinationTableName="dbo.gtp_thua";
            foreach(DataColumn col in table.Columns)bulk.ColumnMappings.Add(col.ColumnName,col.ColumnName);
            bulk.WriteToServer(table);
            Audit(db,Id(u),"gtp_import",$"{sheet}: {rows.Length} thửa");db.Commit();
        }
        catch(SqlException e)when(Duplicate(e)){throw Bad("Trùng mã thửa trong GTP.");}
        return new {ok=true,sheet,thua=rows.Length};
    }
    object ReadGtp(Db db,string sheet)
    {
        db.Begin();
        var s=db.Row("SELECT * FROM gtp_sheets WITH(HOLDLOCK) WHERE sheet=@p0",sheet)??throw new ApiError(404,"Chưa có GTP cho tờ này.");
        var thua=db.Rows("SELECT * FROM gtp_thua WHERE sheet_id=@p0 ORDER BY id",Id(s)).Select(r=>new
        {
            thuaDatId=r["thua_dat_id"],soHieuToBanDo=s["to_ban_do"],soThuTuThua=r["so_thua"],dienTich=r["dien_tich"],diaChi=r["dia_chi"],
            owners=JsonSerializer.Deserialize<JsonElement>(S(r,"owners")),ringElems=JsonSerializer.Deserialize<JsonElement>(S(r,"ring_elems")),labelIds=JsonSerializer.Deserialize<JsonElement>(S(r,"label_ids"))
        }).ToArray();
        db.Commit();return new {sheet,meta=new {MaXa=s["ma_xa"],soHieuBanDo=s["to_ban_do"],TenXa=s["ten_xa"]},thua};
    }
}




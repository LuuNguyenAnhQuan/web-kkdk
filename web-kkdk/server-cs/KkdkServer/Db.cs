using Microsoft.Data.SqlClient;
using System.Data;

sealed class Db : IDisposable
{
    public SqlConnection Connection { get; }
    public SqlTransaction? Transaction { get; private set; }
    public Db(string connectionString)
    {
        Connection = new SqlConnection(connectionString);
        Connection.Open();
    }
    public void Begin() => Transaction = Connection.BeginTransaction();
    public void Commit() { Transaction!.Commit(); Transaction.Dispose(); Transaction = null; }
    public void Dispose() { Transaction?.Dispose(); Connection.Dispose(); }
    public SqlCommand Command(string sql, params object?[] args)
    {
        var cmd = new SqlCommand(sql, Connection, Transaction);
        for (int i = 0; i < args.Length; i++)
        {
            var p = cmd.Parameters.Add("@p" + i, args[i] switch
            {
                int => SqlDbType.Int, long => SqlDbType.BigInt, double => SqlDbType.Float,
                _ => SqlDbType.NVarChar
            });
            // nvarchar(max) làm SQL Server quét cả chỉ mục: chỉ dùng khi chuỗi dài hơn 4000.
            if (p.SqlDbType == SqlDbType.NVarChar) p.Size = args[i] is string { Length: > 4000 } ? -1 : 4000;
            p.Value = args[i] ?? DBNull.Value;
        }
        return cmd;
    }
    public int Exec(string sql, params object?[] args)
    { using var cmd = Command(sql, args); return cmd.ExecuteNonQuery(); }
    public object? Scalar(string sql, params object?[] args)
    { using var cmd = Command(sql, args); return cmd.ExecuteScalar(); }
    public List<Dictionary<string, object?>> Rows(string sql, params object?[] args)
    {
        using var cmd = Command(sql, args);
        using var reader = cmd.ExecuteReader();
        var list = new List<Dictionary<string, object?>>();
        while (reader.Read())
        {
            var row = new Dictionary<string, object?>();
            for (int i = 0; i < reader.FieldCount; i++)
                row.Add(reader.GetName(i), reader.IsDBNull(i) ? null : reader.GetValue(i));
            list.Add(row);
        }
        return list;
    }
    public Dictionary<string, object?>? Row(string sql, params object?[] args) => Rows(sql, args).FirstOrDefault();
}

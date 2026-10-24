$ErrorActionPreference='Stop'
[Console]::InputEncoding=New-Object System.Text.UTF8Encoding($false)
[Console]::OutputEncoding=New-Object System.Text.UTF8Encoding($false)
$connection=$null
try {
 $inputData=[Console]::In.ReadToEnd() | ConvertFrom-Json
 $connection=New-Object System.Data.SqlClient.SqlConnection $env:CLAIMDESK_SQL
 $connection.Open()
 $command=$connection.CreateCommand()
 $command.CommandTimeout=30
 $command.CommandText=$inputData.sql
 foreach($entry in $inputData.parameters.PSObject.Properties) {
  $value=$entry.Value
  $parameter=$command.Parameters.Add('@'+$entry.Name,[System.Data.SqlDbType]::NVarChar,-1)
  if($null -eq $value){$parameter.Value=[DBNull]::Value}else{$parameter.Value=[string]$value}
 }
 $reader=$command.ExecuteReader()
 $sets=New-Object 'System.Collections.Generic.List[object]'
 do {
  if($reader.FieldCount -gt 0){
   $rows=New-Object 'System.Collections.Generic.List[object]'
   while($reader.Read()){
    $row=[ordered]@{}
    for($i=0;$i -lt $reader.FieldCount;$i++){
     $value=$reader.GetValue($i)
     if($value -is [DBNull]){$value=$null}
     elseif($value -is [DateTime]){$value=$value.ToString("yyyy-MM-ddTHH:mm:ss.fffZ")}
     elseif($value -is [byte[]]){$value=[Convert]::ToBase64String($value)}
     $row[$reader.GetName($i)]=$value
    }
    $rows.Add([pscustomobject]$row)
   }
   $sets.Add(@($rows.ToArray()))
  }
 }while($reader.NextResult())
 $reader.Close()
 $result=@{sets=@($sets.ToArray())} | ConvertTo-Json -Depth 30 -Compress
 [Console]::WriteLine($result)
}catch{
 [Console]::Error.WriteLine($_.Exception.Message)
 exit 1
}finally{if($null -ne $connection){$connection.Dispose()}}

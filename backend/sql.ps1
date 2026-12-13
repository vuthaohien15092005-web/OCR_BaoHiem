param([switch]$Session,[switch]$Pool)
$ErrorActionPreference='Stop'
[Console]::InputEncoding=New-Object System.Text.UTF8Encoding($false)
[Console]::OutputEncoding=New-Object System.Text.UTF8Encoding($false)
$connection=$null
function Invoke-Query($inputData) {
 $command=$connection.CreateCommand()
 $command.CommandTimeout=30
 $command.CommandText=$inputData.sql
 foreach($entry in $inputData.parameters.PSObject.Properties) {
  $value=$entry.Value
  $parameter=$command.Parameters.Add('@'+$entry.Name,[System.Data.SqlDbType]::NVarChar,-1)
  if($null -eq $value){$parameter.Value=[DBNull]::Value}else{$parameter.Value=[Convert]::ToString($value,[Globalization.CultureInfo]::InvariantCulture)}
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
 $command.Dispose()
 $result=@{sets=@($sets.ToArray())} | ConvertTo-Json -Depth 30 -Compress
 [Console]::WriteLine($result)
}
if($Pool){
 # Long-lived worker: one JSON request per line, one JSON reply per line.
 # Each request gets its own (ADO.NET-pooled) connection, so session state never leaks between requests.
 while($null -ne ($line=[Console]::In.ReadLine())){
  if($line.Trim() -eq ''){continue}
  try{
   $inputData=$line | ConvertFrom-Json
   $connection=New-Object System.Data.SqlClient.SqlConnection $env:CLAIMDESK_SQL
   $connection.Open()
   Invoke-Query $inputData
  }catch{
   [Console]::WriteLine((@{error=[string]$_.Exception.Message} | ConvertTo-Json -Compress))
  }finally{
   if($null -ne $connection){$connection.Dispose();$connection=$null}
  }
 }
 exit 0
}
try {
 $connection=New-Object System.Data.SqlClient.SqlConnection $env:CLAIMDESK_SQL
 if($Session){
  $connection.Open()
  while($null -ne ($line=[Console]::In.ReadLine())){
   Invoke-Query ($line | ConvertFrom-Json)
  }
 }else{
  $inputData=[Console]::In.ReadToEnd() | ConvertFrom-Json
  $connection.Open()
  Invoke-Query $inputData
 }
}catch{
 [Console]::Error.WriteLine($_.Exception.Message)
 exit 1
}finally{if($null -ne $connection){$connection.Dispose()}}

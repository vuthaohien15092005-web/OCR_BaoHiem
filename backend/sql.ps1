param([switch]$Worker)
$ErrorActionPreference='Stop'
[Console]::InputEncoding=New-Object System.Text.UTF8Encoding($false)
[Console]::OutputEncoding=New-Object System.Text.UTF8Encoding($false)
function Invoke-SqlRequest($inputData) {
 $connection=$null;$command=$null;$reader=$null
 try {
  $connection=New-Object System.Data.SqlClient.SqlConnection $env:CLAIMDESK_SQL
  $connection.Open()
  $command=$connection.CreateCommand()
  $command.CommandTimeout=30
  $command.CommandText=$inputData.sql
  foreach($entry in $inputData.parameters.PSObject.Properties) {
   $parameter=$command.Parameters.Add('@'+$entry.Name,[System.Data.SqlDbType]::NVarChar,-1)
   if($null -eq $entry.Value){$parameter.Value=[DBNull]::Value}else{$parameter.Value=[string]$entry.Value}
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
  return @{id=$inputData.id;sets=@($sets.ToArray())}
 }catch{
  return @{id=$inputData.id;error=$_.Exception.Message}
 }finally{
  if($null -ne $reader){$reader.Dispose()}
  if($null -ne $command){$command.Dispose()}
  # Returning to SqlClient's process-local pool enables connection reuse.
  if($null -ne $connection){$connection.Dispose()}
 }
}
if($Worker){
 while($null -ne ($line=[Console]::In.ReadLine())){
  try{$inputData=$line|ConvertFrom-Json;$result=Invoke-SqlRequest $inputData}
  catch{$result=@{id=$null;error=$_.Exception.Message}}
  [Console]::WriteLine(($result|ConvertTo-Json -Depth 30 -Compress))
 }
}else{
 try {
  $inputData=[Console]::In.ReadToEnd()|ConvertFrom-Json
  $result=Invoke-SqlRequest $inputData
  if($result.error){[Console]::Error.WriteLine($result.error);exit 1}
  [Console]::WriteLine(($result|ConvertTo-Json -Depth 30 -Compress))
 }catch{[Console]::Error.WriteLine($_.Exception.Message);exit 1}
}

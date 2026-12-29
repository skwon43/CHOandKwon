# Offline speech only. For use with the isolated local voice test on Windows.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech
$folder = Join-Path $PSScriptRoot '..\.data'
[void][IO.Directory]::CreateDirectory($folder)
$voice = [System.Speech.Synthesis.SpeechSynthesizer]::new()
$buffer = [IO.MemoryStream]::new()
try {
    $format = [System.Speech.AudioFormat.SpeechAudioFormatInfo]::new(8000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)
    $voice.SetOutputToAudioStream($buffer, $format)
    if ($voice.Voice.Culture.TwoLetterISOLanguageName -eq 'ko') {
        $voice.Speak('안녕하세요. 뒤에 계신 분들도 제 목소리가 잘 들리시나요?')
    } else {
        $voice.Speak('Hello everyone. Can you hear my voice at the back of the room?')
    }
    $samples = $buffer.ToArray()
    if ($samples.Length -lt 16000) { throw 'A local speech voice is required.' }
    [IO.File]::WriteAllBytes((Join-Path $folder 'duck-speech.pcm'), $samples)
    Write-Output ("Local speech fixture: {0} s, {1}" -f ($samples.Length / 16000), $voice.Voice.Culture)
} finally {
    $voice.Dispose()
    $buffer.Dispose()
}

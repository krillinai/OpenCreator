# FonadaLabs Kapture V3 transcription

OpenCreator can use FonadaLabs Kapture V3 for audio and video transcription and for the transcription stage of video translation. It uses a FonadaLabs API key that you configure locally.

In **Settings → AI Services → Custom configuration → Transcription**, choose **FonadaLabs Kapture V3**. Enter the Base URL (the default is `https://api.fonada.ai`) and your API Key, then save the settings. The key is stored through the local Runtime's credential storage; do not put it in the repository.

In **Video Transcription**, **Audio Transcription**, or **Video Translation**, choose **FonadaLabs Kapture V3** as the transcription model and select the language spoken in the source media. The source-language list is limited to English, Hindi, Bengali, Gujarati, Kannada, Malayalam, Marathi, Odia, Punjabi, Tamil, and Telugu. Kapture V3 supplies segment timestamps for subtitles. Translation and dubbing use the separately selected text and speech services.

You can choose the custom FonadaLabs transcription service while signed in to OpenCreator. The official model catalog lists only OpenCreator-managed models; it does not list custom providers. If the model is unavailable, confirm that Custom configuration has a saved API key and that the local Runtime is connected.

Each audio request to FonadaLabs must be nonempty and no larger than 25 MB. The Runtime sends it to `POST /v3/asr/transcribe` and expects timed transcript chunks. An API error or a response without valid timed chunks causes the transcription task to fail.

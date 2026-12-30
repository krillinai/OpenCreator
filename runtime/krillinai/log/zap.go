package log

import (
	"fmt"
	"os"

	"go.uber.org/zap"
	"go.uber.org/zap/zapcore"
)

var Logger *zap.Logger

func InitLogger() {
	cliMode := os.Getenv("OPENCREATOR_KRILLINAI_CLI") == "1"
	consoleWriter := os.Stdout
	if cliMode {
		consoleWriter = os.Stderr
	}
	consoleSyncer := zapcore.AddSync(consoleWriter)

	encoderConfig := zap.NewProductionEncoderConfig()
	encoderConfig.EncodeTime = zapcore.ISO8601TimeEncoder

	consoleCore := zapcore.NewCore(zapcore.NewConsoleEncoder(encoderConfig), consoleSyncer, zap.InfoLevel)

	file, err := os.OpenFile("app.log", os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0666)
	if err != nil {
		if cliMode {
			_, _ = fmt.Fprintf(os.Stderr, "krillinai: failed to open app.log, falling back to stderr logging: %v\n", err)
		}
		Logger = zap.New(consoleCore, zap.AddCaller())
		return
	}

	fileSyncer := zapcore.AddSync(file)
	core := zapcore.NewTee(
		zapcore.NewCore(zapcore.NewJSONEncoder(encoderConfig), fileSyncer, zap.DebugLevel),
		consoleCore,
	)

	Logger = zap.New(core, zap.AddCaller())
}

func GetLogger() *zap.Logger {
	if Logger == nil {
		return zap.NewNop()
	}
	return Logger
}

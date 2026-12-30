package dubbing

import core "krillin-ai/internal/dubbingcore"

var CleanTextForSpeech = core.CleanTextForSpeech
var IsSilenceOnlyText = core.IsSilenceOnlyText

type DurationEstimator = core.DurationEstimator
type CalibratingEstimator = core.CalibratingEstimator

const MinTargetSpeechBudgetDurationMS = core.MinTargetSpeechBudgetDurationMS

var TargetSpeechCharBudget = core.TargetSpeechCharBudget

type StatisticalEstimator = core.StatisticalEstimator

var NewStatisticalEstimator = core.NewStatisticalEstimator

type HeuristicEstimator = core.HeuristicEstimator

var NewHeuristicEstimator = core.NewHeuristicEstimator
var AllocateSafeBorrowing = core.AllocateSafeBorrowing
var borrowedWindowDuration = core.BorrowedWindowDuration
var isPostFitUnderrun = core.IsPostFitUnderrun
var normalizeHardSpeedBounds = core.NormalizeHardSpeedBounds
var FitSegments = core.FitSegments
var FitSegmentsWithConfig = core.FitSegmentsWithConfig
var roundSpeed4 = core.RoundSpeed4
var normalizeTimingConfig = core.NormalizeTimingConfig
var FitTimeline = core.FitTimeline

const hardSpeedMinDefault = core.HardSpeedMinDefault
const hardSpeedMaxDefault = core.HardSpeedMaxDefault

var subtitleLength = core.SubtitleLength
var estimateSpokenUnits = core.EstimateSpokenUnits
var MaxShortCueGraphemes = core.MaxShortCueGraphemes
var SplitShortCuesStrict = core.SplitShortCuesStrict
var BuildItemShortCues = core.BuildItemShortCues
var roundMillis = core.RoundMillis
var compactSameText = core.CompactSameText

const MaxShortCueGraphemesLatin = core.MaxShortCueGraphemesLatin
const MaxShortCueGraphemesCJK = core.MaxShortCueGraphemesCJK

type Config = core.Config

var DefaultConfig = core.DefaultConfig

type DubbingShortCue = core.DubbingShortCue
type Cue = core.Cue
type PlanItem = core.PlanItem
type Chunk = core.Chunk
type Report = core.Report
type CommandRunner = core.CommandRunner
type DurationProbe = core.DurationProbe
type SpeechBoundsProbe = core.SpeechBoundsProbe
type Dependencies = core.Dependencies
type TextOptimizer = core.TextOptimizer
type SourceAwareTextOptimizer = core.SourceAwareTextOptimizer
type MeasuredSourceAwareTextOptimizer = core.MeasuredSourceAwareTextOptimizer
type RewriteContext = core.RewriteContext
type ContextualMeasuredTextOptimizer = core.ContextualMeasuredTextOptimizer

const DubbingDirName = core.DubbingDirName
const DubbingInputFileName = core.DubbingInputFileName
const DubbingPlanFileName = core.DubbingPlanFileName
const DubbingReportName = core.DubbingReportName
const DubSubtitleFileName = core.DubSubtitleFileName
const DubbingAlignmentFile = core.DubbingAlignmentFile
const DefaultMaxSubtitleChars = core.DefaultMaxSubtitleChars
const IssueStateOK = core.IssueStateOK
const IssueStateOverrun = core.IssueStateOverrun
const IssueStateUnderrun = core.IssueStateUnderrun

type alignmentManifestRecord = core.AlignmentManifestRecord

const measuredRewriteQualityTargetRatio = core.MeasuredRewriteQualityTargetRatio

var optimizerTextIsShorter = core.OptimizerTextIsShorter
var rewriteCharacterBudget = core.RewriteCharacterBudget
var maxInt = core.MaxInt
var normalizeOptimizerText = core.NormalizeOptimizerText
var planSlot = core.PlanSlot
var compressTriggerCeiling = core.CompressTriggerCeiling
var needsExpandAdaptation = core.NeedsExpandAdaptation
var ExtractNormalizedNumbers = core.ExtractNormalizedNumbers
var validateDubbingTargetScript = core.ValidateDubbingTargetScript
var ValidateRewriteCandidate = core.ValidateRewriteCandidate

type batchAdaptFeedback = core.BatchAdaptFeedback
type batchAdaptItemInput = core.BatchAdaptItemInput

var effectiveExpandWindow = core.EffectiveExpandWindow

type adaptPassMode = core.AdaptPassMode

const mvpBatchSize = core.MvpBatchSize
const maxLLMRounds = core.MaxLLMRounds
const adaptPassBidirectional = core.AdaptPassBidirectional
const adaptPassPostReborrowCompress = core.AdaptPassPostReborrowCompress
const adaptPassHardOverrunRescue = core.AdaptPassHardOverrunRescue

type PreflightReport = core.PreflightReport

var calibrationSamples = core.CalibrationSamples

type estimatedRewriteItem = core.EstimatedRewriteItem

var rewriteContextFor = core.RewriteContextFor

const preflightBatchSize = core.PreflightBatchSize

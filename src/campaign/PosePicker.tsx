import { GENERATION_POSES, POSES, type GenerationPose } from "../activate/types";
import { ChoiceGroup, type ChoiceOption } from "./ChoiceGroup";

const POSE_HINTS: Record<GenerationPose, string> = {
  stronger: "Giơ nắm tay cổ vũ",
  faster: "Đưa nắm tay về phía trước",
  better: "Giơ một ngón trỏ",
};
const POSE_OPTIONS: readonly ChoiceOption<GenerationPose>[] = GENERATION_POSES.map(pose => ({ value: pose, label: POSES[pose], description: POSE_HINTS[pose] }));

interface PosePickerProps { value: GenerationPose; onChange: (pose: GenerationPose) => void; disabled?: boolean }

export function PosePicker({ value, onChange, disabled = false }: PosePickerProps) {
  return <ChoiceGroup legend="Dáng pose" name="campaign-pose" options={POSE_OPTIONS} value={value} onChange={onChange} disabled={disabled} />;
}

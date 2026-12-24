import { ProgressContent } from '../../_components/progress-content'

export default async function ProgressGoalScreen({ params }: Readonly<{ params: Promise<{ id: string }> }>) {
  const { id } = await params
  return <ProgressContent screen="goals" goalId={id} />
}

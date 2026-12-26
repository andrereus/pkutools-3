import { useStore } from '../stores/index'
import {
  convertBloodValue,
  LAB_UNIT_LABELS,
  type BloodSubstance,
  type LabUnit
} from '#shared/utils/blood-units'

export interface BloodTargets {
  bloodPheMin: number | null
  bloodPheMax: number | null
  bloodTyrMin: number | null
  bloodTyrMax: number | null
}

const targetSubstances: Record<keyof BloodTargets, BloodSubstance> = {
  bloodPheMin: 'phe',
  bloodPheMax: 'phe',
  bloodTyrMin: 'tyrosine',
  bloodTyrMax: 'tyrosine'
}
const targetKeys = Object.keys(targetSubstances) as (keyof BloodTargets)[]

export const useLabUnitChange = () => {
  const store = useStore()
  const confirm = useConfirm()
  const { t } = useI18n()

  // The unit and target ranges to save. When a new unit would change what the
  // stored numbers mean, the user is asked whether to convert them; the server
  // then converts the blood values along with the save. Null when the question
  // is dismissed, so nothing is saved.
  const resolveLabUnit = async (
    labUnit: LabUnit,
    targets: BloodTargets
  ): Promise<(BloodTargets & { labUnit: LabUnit; convertBloodValues?: true }) | null> => {
    const from = store.settings.labUnit
    const asEntered = { ...targets, labUnit }
    if (labUnit === from) return asEntered

    // A target edited together with the unit is already entered in the new one
    const oldTargets = targetKeys.filter(
      (key) => targets[key] !== null && targets[key] === store.settings[key]
    )
    // Blood values that haven't loaded yet may exist
    const hasBloodValues = !store.labValuesLoaded || store.labValues.length > 0
    if (!hasBloodValues && oldTargets.length === 0) return asEntered

    const answer = await confirm.confirm({
      title: t('settings.unit-change-title'),
      message: t('settings.unit-change-message', {
        from: LAB_UNIT_LABELS[from],
        to: LAB_UNIT_LABELS[labUnit]
      }),
      confirmLabel: t('settings.unit-change-convert'),
      cancelLabel: t('settings.unit-change-keep'),
      variant: 'default'
    })
    if (answer === null) return null
    if (!answer) return asEntered

    const converted = Object.fromEntries(
      oldTargets.map((key) => [
        key,
        convertBloodValue(targets[key]!, targetSubstances[key], labUnit)
      ])
    )
    return { ...asEntered, ...converted, convertBloodValues: true }
  }

  return { resolveLabUnit }
}

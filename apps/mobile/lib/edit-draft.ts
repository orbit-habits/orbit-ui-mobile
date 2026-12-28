import { useEffect, useRef, useState } from 'react'
import { createUseEditDraft } from '@orbit/shared/hooks'
import { mobileEditDraftStorage } from './creation-draft-storage'

/** The edit draft of the phone. AsyncStorage keeps it after the system closes the app: https://developer.android.com/topic/libraries/architecture/views/saving-states-views */
export const useEditDraft = createUseEditDraft({ useState, useEffect, useRef }, mobileEditDraftStorage)

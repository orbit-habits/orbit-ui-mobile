import {
  useMutation,
  type DefaultError,
  type MutateOptions,
  type UseMutationOptions,
} from '@tanstack/react-query'
import { getAccountGeneration } from '@/lib/session-epoch'

interface AccountScopedVariables<TVariables> {
  input: TVariables
  accountGeneration: number
}

function scopeToAccount<TVariables>(input: TVariables): AccountScopedVariables<TVariables> {
  return { input, accountGeneration: getAccountGeneration() }
}

function stillHeld<TVariables>(variables: AccountScopedVariables<TVariables>): boolean {
  return getAccountGeneration() === variables.accountGeneration
}

function unwrapMutateOptions<TData, TError, TVariables, TOnMutateResult>(
  mutateOptions: MutateOptions<TData, TError, TVariables, TOnMutateResult> | undefined,
): MutateOptions<TData, TError, AccountScopedVariables<TVariables>, TOnMutateResult> | undefined {
  if (!mutateOptions) return undefined
  const { onSuccess, onError, onSettled } = mutateOptions
  return {
    onSuccess: (data, variables, onMutateResult, context) => {
      if (stillHeld(variables)) onSuccess?.(data, variables.input, onMutateResult, context)
    },
    onError: (error, variables, onMutateResult, context) => {
      if (stillHeld(variables)) onError?.(error, variables.input, onMutateResult, context)
    },
    onSettled: (data, error, variables, onMutateResult, context) => {
      if (stillHeld(variables)) onSettled?.(data, error, variables.input, onMutateResult, context)
    },
  }
}

/**
 * A `useMutation` that keeps the account generation read inside `mutate`, synchronously, and drops
 * `onSuccess`, `onError` and `onSettled` after a sign out or a login, so a late answer of the
 * previous account writes nothing into the next one.
 */
export function useAccountScopedMutation<
  TData = unknown,
  TError = DefaultError,
  TVariables = void,
  TOnMutateResult = unknown,
>(
  options: Omit<UseMutationOptions<TData, TError, TVariables, TOnMutateResult>, 'mutationFn'> & {
    mutationFn: (variables: TVariables) => Promise<TData>
  },
) {
  const { mutationFn, onMutate, onSuccess, onError, onSettled, ...rest } = options
  const mutation = useMutation<TData, TError, AccountScopedVariables<TVariables>, TOnMutateResult>({
    ...rest,
    mutationFn: ({ input }) => mutationFn(input),
    onMutate: onMutate && ((variables, context) => onMutate(variables.input, context)),
    onSuccess: (data, variables, onMutateResult, context) =>
      stillHeld(variables) ? onSuccess?.(data, variables.input, onMutateResult, context) : undefined,
    onError: (error, variables, onMutateResult, context) =>
      stillHeld(variables) ? onError?.(error, variables.input, onMutateResult, context) : undefined,
    onSettled: (data, error, variables, onMutateResult, context) =>
      stillHeld(variables) ? onSettled?.(data, error, variables.input, onMutateResult, context) : undefined,
  })

  return {
    ...mutation,
    variables: mutation.variables?.input,
    mutate: (
      variables: TVariables,
      mutateOptions?: MutateOptions<TData, TError, TVariables, TOnMutateResult>,
    ) => mutation.mutate(scopeToAccount(variables), unwrapMutateOptions(mutateOptions)),
    mutateAsync: (
      variables: TVariables,
      mutateOptions?: MutateOptions<TData, TError, TVariables, TOnMutateResult>,
    ) => mutation.mutateAsync(scopeToAccount(variables), unwrapMutateOptions(mutateOptions)),
  }
}

import React, { useState } from 'react';
import { StyleSheet, Text, TextInput, TextInputProps, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { RegistrationFieldName, registrationHint, validateRegistrationField } from '../utils/registrationValidation';

export function RegistrationField({ field, label, value, onChangeText, children, ...props }: TextInputProps & {
  field: RegistrationFieldName; label: string; value: string; children?: React.ReactNode;
}) {
  const { t } = useTranslation();
  const [touched, setTouched] = useState(false);
  const issue = validateRegistrationField(field, value);
  const showError = Boolean(issue && (touched || value.length > 0));
  const description = issue ? t(issue.key, issue.values ?? {}) : '';
  return (
    <View style={styles.group}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        {...props}
        testID={`registration-${field}`}
        accessibilityLabel={label}
        accessibilityHint={description}
        value={value}
        onChangeText={text => { setTouched(true); onChangeText?.(text); }}
        onBlur={event => { setTouched(true); props.onBlur?.(event); }}
        autoCorrect={false}
        style={[styles.input, showError && styles.invalid]}
      />
      <Text
        testID={`registration-${field}-feedback`}
        accessibilityLiveRegion="polite"
        style={[styles.hint, showError ? styles.error : styles.hidden]}
      >
        {showError ? description : ''}
      </Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  group: { marginBottom: 20 },
  label: { color: '#6b7280', fontSize: 14, marginBottom: 6, fontWeight: '500' },
  input: { fontSize: 17, color: '#1C1C1E', paddingVertical: 6, paddingHorizontal: 0, borderBottomWidth: 1.5, borderBottomColor: '#E5E5EA' },
  invalid: { borderBottomColor: '#B42318' },
  hint: { color: '#636366', fontSize: 13, lineHeight: 18, marginTop: 6 },
  error: { color: '#B42318' },
  hidden: { height: 0, marginTop: 0, opacity: 0 },
});

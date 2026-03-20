import {StyleSheet} from 'react-native';

const styles = StyleSheet.create({
	container: {
        flexDirection: 'row', 
        justifyContent: 'space-between',
        alignItems: 'center',
        padding: 20,
        borderRadius: 10,
        marginHorizontal: 4,
        marginVertical: 2,
    },
    containerSelected: {
        borderWidth: 2,
        borderColor: '#1c1c1c',
        backgroundColor: '#f5f5f5',
    },
    type: {
        fontWeight: 'bold',
        fontSize: 18,
    },
    time: {
        color: '#5d5d5d',
    },
    price: {
        fontWeight: 'bold',
        fontSize: 18,
        marginLeft: 5,
    },    
    image: {
		width: 70,
		height: 50,
		resizeMode: "contain",
	},
	middleContainer: {
		flex: 1,
		marginHorizontal: 10,
	},
	rightContainer: {
		width: 100,
		justifyContent: "flex-end",
        flexDirection: 'row',
        alignItems: 'center',
	},
});
export default styles;